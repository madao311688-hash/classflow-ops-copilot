import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const seedPath = path.join(moduleDir, "..", "data", "seed.json");
const seed = JSON.parse(fs.readFileSync(seedPath, "utf8"));

const byId = (items, id) => items.find((item) => item.id === id);
const minutes = (time) => {
  const [hours, minute] = time.split(":").map(Number);
  return hours * 60 + minute;
};
const clock = (value) => {
  const hours = Math.floor(value / 60);
  const minute = value % 60;
  return `${String(hours).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

export function overlap(startA, endA, startB, endB) {
  return minutes(startA) < minutes(endB) && minutes(startB) < minutes(endA);
}

export function getOverview() {
  const stats = getFeedbackStats();
  return {
    organization: seed.organization,
    metrics: {
      upcomingSessions: seed.schedules.length,
      confirmedBookings: seed.bookings.filter((item) => item.status === "confirmed").length,
      pendingBookings: seed.bookings.filter((item) => item.status === "pending").length,
      averageRating: stats.average
    },
    schedule: enrichSchedules(seed.schedules),
    students: seed.students.map(({ id, name, grade }) => ({ id, name, grade })),
    bookings: queryBookings(),
    stats
  };
}

export function enrichSchedules(schedules = seed.schedules) {
  return schedules.map((schedule) => {
    const course = byId(seed.courses, schedule.courseId);
    return {
      ...schedule,
      courseName: course?.name ?? "未命名课程",
      teacherName: byId(seed.teachers, schedule.teacherId)?.name ?? "未知教师",
      roomName: byId(seed.rooms, schedule.roomId)?.name ?? "未知教室",
      studentNames: schedule.studentIds
        .map((id) => byId(seed.students, id)?.name)
        .filter(Boolean)
    };
  });
}

export function evaluateSchedule(input) {
  const target = byId(seed.schedules, input.scheduleId);
  if (!target) {
    throw new Error("未找到该排课记录");
  }

  const date = input.date || target.date;
  const startTime = input.startTime || target.startTime;
  const endTime = input.endTime || target.endTime;
  const teacherId = input.teacherId || target.teacherId;
  const roomId = input.roomId || target.roomId;
  const studentIds = new Set(target.studentIds);

  if (minutes(startTime) >= minutes(endTime)) {
    throw new Error("结束时间必须晚于开始时间");
  }

  const conflicts = seed.schedules
    .filter((item) => item.id !== target.id && item.date === date)
    .filter((item) => overlap(startTime, endTime, item.startTime, item.endTime))
    .map((item) => {
      const reasons = [];
      if (item.teacherId === teacherId) reasons.push("教师时间冲突");
      if (item.roomId === roomId) reasons.push("教室占用冲突");
      if (item.studentIds.some((id) => studentIds.has(id))) reasons.push("学员时间冲突");
      return { item, reasons };
    })
    .filter(({ reasons }) => reasons.length > 0)
    .map(({ item, reasons }) => ({
      id: item.id,
      courseName: byId(seed.courses, item.courseId)?.name,
      teacherName: byId(seed.teachers, item.teacherId)?.name,
      roomName: byId(seed.rooms, item.roomId)?.name,
      time: `${item.startTime}-${item.endTime}`,
      reason: reasons.join(" / ")
    }));

  return {
    feasible: conflicts.length === 0,
    proposal: {
      scheduleId: target.id,
      date,
      startTime,
      endTime,
      teacherId,
      roomId
    },
    conflicts,
    alternatives: conflicts.length
      ? findAlternatives({
          date,
          teacherId,
          roomId,
          studentIds: target.studentIds,
          excludeId: target.id,
          desiredStart: startTime,
          duration: minutes(endTime) - minutes(startTime)
        })
      : []
  };
}

export function findAlternatives({
  date,
  teacherId,
  roomId,
  studentIds = [],
  excludeId,
  desiredStart,
  duration
}) {
  const occupied = seed.schedules.filter((item) => item.date === date && item.id !== excludeId);
  const students = new Set(studentIds);
  const suggestions = [];
  const desiredMinutes = desiredStart ? minutes(desiredStart) : 12 * 60;

  for (let cursor = 8 * 60; cursor + duration <= 22 * 60; cursor += 30) {
    const startTime = clock(cursor);
    const endTime = clock(cursor + duration);
    const hasConflict = occupied.some(
      (item) =>
        overlap(startTime, endTime, item.startTime, item.endTime) &&
        (item.teacherId === teacherId ||
          item.roomId === roomId ||
          item.studentIds.some((id) => students.has(id)))
    );
    if (!hasConflict) {
      suggestions.push({ cursor, startTime, endTime });
    }
  }

  return suggestions
    .sort((a, b) => Math.abs(a.cursor - desiredMinutes) - Math.abs(b.cursor - desiredMinutes))
    .slice(0, 3)
    .map(({ startTime, endTime }) => ({ startTime, endTime }));
}

export function queryBookings(filters = {}) {
  return seed.bookings
    .filter((booking) => !filters.studentId || booking.studentId === filters.studentId)
    .filter((booking) => !filters.status || booking.status === filters.status)
    .map((booking) => {
      const schedule = byId(seed.schedules, booking.scheduleId);
      const course = schedule ? byId(seed.courses, schedule.courseId) : null;
      return {
        ...booking,
        studentName: byId(seed.students, booking.studentId)?.name ?? "未知学员",
        courseName: course?.name ?? "课次已删除",
        date: schedule?.date ?? "",
        time: schedule ? `${schedule.startTime}-${schedule.endTime}` : "",
        roomName: schedule ? byId(seed.rooms, schedule.roomId)?.name : ""
      };
    })
    .filter((booking) => !filters.date || booking.date === filters.date)
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
}

export function generateFeedback(input) {
  const student = byId(seed.students, input.studentId);
  if (!student) throw new Error("未找到学员");

  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error("星级评分必须是 1 到 5 的整数");
  }

  const courseName = String(input.courseName || "本阶段课程").trim();
  const keywords = Array.isArray(input.keywords)
    ? input.keywords.map((item) => String(item).trim()).filter(Boolean).slice(0, 4)
    : [];
  const focus = keywords.length ? keywords.join("、") : "课堂参与和知识掌握";
  const performanceByRating = {
    5: "今天的专注度和主动思考都很突出，知识迁移做得很好",
    4: "今天整体掌握扎实，课堂参与积极，个别细节还有提升空间",
    3: "今天完成了主要学习目标，但关键步骤还需要再巩固",
    2: "今天遇到了不少困难，不过已经定位到需要优先补齐的环节",
    1: "今天的学习状态需要重点调整，我们会一起制定更小的跟进目标"
  };
  const nextActionByRating = {
    5: "建议完成一道拓展题，并把解题思路讲给家长听。",
    4: "建议复盘错题中的关键步骤，下次课做一次快速抽查。",
    3: "建议完成基础巩固清单，并在课前向老师提交一个仍不确定的问题。",
    2: "建议先完成 20 分钟基础练习，教务将在两天后跟进一次。",
    1: "建议家长与老师进行一次 10 分钟沟通，并约定下一次可检查的小目标。"
  };

  return {
    studentId: student.id,
    studentName: student.name,
    courseName,
    rating,
    subject: `${student.name} · ${courseName}课后反馈`,
    body: `${student.name}今天完成了${courseName}的学习。${performanceByRating[rating]}。本次重点关注：${focus}。${nextActionByRating[rating]}`,
    nextAction: nextActionByRating[rating],
    generatedBy: "local-template",
    requiresHumanReview: true
  };
}

export function getFeedbackStats() {
  const ratings = seed.feedbacks.map((item) => item.rating);
  const distribution = [1, 2, 3, 4, 5].map((rating) => ({
    rating,
    count: ratings.filter((value) => value === rating).length
  }));
  const average = ratings.length
    ? Number((ratings.reduce((sum, value) => sum + value, 0) / ratings.length).toFixed(1))
    : 0;

  return {
    total: ratings.length,
    average,
    distribution,
    recent: seed.feedbacks
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5)
      .map((item) => ({
        ...item,
        studentName: byId(seed.students, item.studentId)?.name ?? "未知学员",
        courseName: byId(seed.courses, item.courseId)?.name ?? "未知课程"
      }))
  };
}

function extractDate(message) {
  const full = message.match(/(\d{4})[-年/](\d{1,2})[-月/](\d{1,2})/);
  if (full) {
    return `${full[1]}-${String(full[2]).padStart(2, "0")}-${String(full[3]).padStart(2, "0")}`;
  }

  const monthDay = message.match(/(\d{1,2})月(\d{1,2})日?/);
  if (monthDay) {
    return `2026-${String(monthDay[1]).padStart(2, "0")}-${String(monthDay[2]).padStart(2, "0")}`;
  }
  return null;
}

function extractTimes(message) {
  return [...message.matchAll(/(?:^|[^\d])(\d{1,2})[:：](\d{2})(?!\d)/g)].map(
    (match) => `${String(match[1]).padStart(2, "0")}:${match[2]}`
  );
}

export function runAgent(message) {
  const text = String(message || "").trim();
  if (!text) throw new Error("请输入需要处理的教务问题");

  const teacher = seed.teachers.find((item) => text.includes(item.name));
  const student = seed.students.find((item) => text.includes(item.name));
  const date = extractDate(text);
  const times = extractTimes(text);
  const trace = [{ step: "理解需求", detail: `收到指令：“${text}”` }];

  if (/排课|调课|调到|调整|课表|冲突|时间/.test(text)) {
    const schedule = seed.schedules.find(
      (item) =>
        (!teacher || item.teacherId === teacher.id) &&
        (!date || item.date === date) &&
        (!times[0] || item.startTime === times[0])
    );
    if (!schedule) {
      return {
        intent: "schedule_help",
        answer: "没有找到完全匹配的课次。请补充教师姓名、日期和原开始时间中的一个或多个条件。",
        trace
      };
    }

    const duration = minutes(schedule.endTime) - minutes(schedule.startTime);
    const startTime = times[1] || schedule.startTime;
    trace.push({ step: "选择工具", detail: "schedule.evaluate" });
    const result = evaluateSchedule({
      scheduleId: schedule.id,
      date: date || schedule.date,
      startTime,
      endTime: clock(minutes(startTime) + duration)
    });
    trace.push({
      step: "校验结果",
      detail: result.feasible ? "未发现资源冲突" : `发现 ${result.conflicts.length} 个冲突`
    });
    return {
      intent: "schedule_adjustment",
      answer: result.feasible
        ? `${schedule.id} 可以调整到 ${startTime}-${clock(minutes(startTime) + duration)}，教师和教室均空闲。`
        : `${schedule.id} 调整后存在冲突。建议改到：${result.alternatives.map((item) => `${item.startTime}-${item.endTime}`).join("、")}。`,
      result,
      trace
    };
  }

  if (/约课|预约|查询|课次|报名/.test(text)) {
    trace.push({ step: "选择工具", detail: "bookings.query" });
    const bookings = queryBookings({ studentId: student?.id, date: date || undefined });
    trace.push({ step: "汇总结果", detail: `找到 ${bookings.length} 条记录` });
    return {
      intent: "booking_query",
      answer: bookings.length
        ? `找到 ${bookings.length} 条约课记录，最近的课次是 ${bookings[0].courseName}（${bookings[0].date} ${bookings[0].time}）。`
        : "没有找到符合条件的约课记录。",
      result: bookings,
      trace
    };
  }

  if (/反馈|点评|评价|星级/.test(text)) {
    trace.push({ step: "选择工具", detail: "feedback.stats" });
    const stats = getFeedbackStats();
    trace.push({ step: "汇总结果", detail: `共 ${stats.total} 条反馈，平均 ${stats.average} 星` });
    return {
      intent: "feedback_stats",
      answer: `当前共 ${stats.total} 条星级反馈，平均 ${stats.average} 星；5 星 ${stats.distribution[4].count} 条，4 星 ${stats.distribution[3].count} 条。`,
      result: stats,
      trace
    };
  }

  return {
    intent: "unknown",
    answer: "我可以处理排课调整、约课查询、课后反馈生成和星级统计。请描述具体对象、日期或目标。",
    trace
  };
}
