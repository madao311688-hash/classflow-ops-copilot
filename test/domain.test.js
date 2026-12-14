import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateSchedule,
  generateFeedback,
  getFeedbackStats,
  overlap,
  queryBookings,
  runAgent
} from "../src/domain.js";

test("时间区间采用半开区间，边界相接不算冲突", () => {
  assert.equal(overlap("18:00", "19:00", "19:00", "20:00"), false);
  assert.equal(overlap("18:30", "19:30", "19:00", "20:00"), true);
});

test("调课检查能识别教师冲突并给出替代时段", () => {
  const result = evaluateSchedule({
    scheduleId: "SCH-001",
    startTime: "19:00",
    endTime: "20:00"
  });

  assert.equal(result.feasible, false);
  assert.match(result.conflicts[0].reason, /教师时间冲突/);
  assert.ok(result.alternatives.length > 0);
  assert.equal(result.alternatives[0].startTime, "18:30");
  assert.ok(!result.alternatives.some((item) => item.startTime === "19:00"));
});

test("没有冲突时返回可执行方案", () => {
  const result = evaluateSchedule({
    scheduleId: "SCH-001",
    startTime: "20:30",
    endTime: "21:00"
  });

  assert.equal(result.feasible, true);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.alternatives, []);
});

test("约课查询支持按学员过滤", () => {
  const bookings = queryBookings({ studentId: "S001" });
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].studentName, "张同学");
});

test("反馈草稿包含风险提示和下一步行动", () => {
  const feedback = generateFeedback({
    studentId: "S001",
    courseName: "初二数学强化",
    rating: 4,
    keywords: ["计算准确率", "主动提问"]
  });

  assert.equal(feedback.requiresHumanReview, true);
  assert.match(feedback.body, /计算准确率、主动提问/);
  assert.ok(feedback.nextAction.length > 0);
});

test("星级统计返回正确的平均值和分布", () => {
  const stats = getFeedbackStats();
  assert.equal(stats.total, 5);
  assert.equal(stats.average, 4.4);
  assert.equal(stats.distribution.reduce((sum, item) => sum + item.count, 0), 5);
});

test("自然语言助手能把调课指令路由到冲突检查工具", () => {
  const result = runAgent("把林老师 12月15日 18:00 的数学课调到 19:00");
  assert.equal(result.intent, "schedule_adjustment");
  assert.equal(result.result.feasible, false);
  assert.ok(result.trace.length >= 3);
});

test("自然语言助手能路由约课查询", () => {
  const result = runAgent("查询张同学的约课记录");
  assert.equal(result.intent, "booking_query");
  assert.equal(result.result.length, 1);
});
