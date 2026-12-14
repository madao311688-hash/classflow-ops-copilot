const state = {
  overview: null
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

async function api(path, body) {
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json();
  if (!response.ok || !payload.ok) {
    throw new Error(payload.error || "请求失败");
  }
  return payload.data;
}

function renderOverview(data) {
  state.overview = data;
  const metrics = [
    ["待执行课次", data.metrics.upcomingSessions, "本周运营视图"],
    ["已确认约课", data.metrics.confirmedBookings, "状态实时汇总"],
    ["待跟进约课", data.metrics.pendingBookings, "需要教务处理"],
    ["平均星级", `${data.metrics.averageRating} / 5`, "来自学员反馈"]
  ];

  $("#metrics").innerHTML = metrics
    .map(
      ([label, value, note]) => `
        <article class="metric-card">
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(value)}</strong>
          <small>${escapeHtml(note)}</small>
        </article>
      `
    )
    .join("");

  $("#schedule-select").innerHTML = data.schedule
    .map(
      (item) =>
        `<option value="${escapeHtml(item.id)}" data-start="${escapeHtml(item.startTime)}">${escapeHtml(
          `${item.date} ${item.startTime} · ${item.courseName} · ${item.teacherName}`
        )}</option>`
    )
    .join("");

  $("#feedback-student").innerHTML = data.students
    .map((student) => `<option value="${escapeHtml(student.id)}">${escapeHtml(student.name)} · ${escapeHtml(student.grade)}</option>`)
    .join("");

  $("#booking-body").innerHTML = data.bookings
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.studentName)}</td>
          <td>${escapeHtml(item.courseName)}</td>
          <td>${escapeHtml(`${item.date} ${item.time}`)}</td>
          <td><span class="status ${item.status === "pending" ? "pending" : ""}">${statusLabel(item.status)}</span></td>
        </tr>
      `
    )
    .join("");

  renderStats(data.stats);
  updateScheduleTimes();
}

function renderStats(stats) {
  $("#stats-average").textContent = `${stats.average}★`;
  const max = Math.max(...stats.distribution.map((item) => item.count), 1);
  $("#rating-bars").innerHTML = stats.distribution
    .slice()
    .reverse()
    .map(
      (item) => `
        <div class="rating-row">
          <span>${item.rating} 星</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max((item.count / max) * 100, 4)}%"></div></div>
          <strong>${item.count}</strong>
        </div>
      `
    )
    .join("");
}

function statusLabel(status) {
  return {
    confirmed: "已确认",
    pending: "待跟进",
    rescheduled: "已调整"
  }[status] || status;
}

function updateScheduleTimes() {
  const option = $("#schedule-select").selectedOptions[0];
  if (!option) return;
  const start = option.dataset.start;
  const [hours, minutes] = start.split(":").map(Number);
  const end = `${String(hours + 1).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  $("#schedule-start").value = start;
  $("#schedule-end").value = end;
}

function renderAgentResult(result) {
  $("#agent-result").innerHTML = `
    <div class="answer">${escapeHtml(result.answer)}</div>
    <ul class="trace-list">
      ${result.trace
        .map(
          (item) =>
            `<li><strong>${escapeHtml(item.step)}</strong><span>${escapeHtml(item.detail)}</span></li>`
        )
        .join("")}
    </ul>
  `;
}

$("#agent-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button[type='submit']");
  button.disabled = true;
  button.firstElementChild.textContent = "正在执行…";
  try {
    const result = await api("/api/agent", { message: $("#agent-input").value });
    renderAgentResult(result);
  } catch (error) {
    $("#agent-result").innerHTML = `<p class="result-warning">${escapeHtml(error.message)}</p>`;
  } finally {
    button.disabled = false;
    button.firstElementChild.textContent = "运行助手";
  }
});

document.querySelectorAll(".prompt-chip").forEach((button) => {
  button.addEventListener("click", () => {
    $("#agent-input").value = button.dataset.prompt;
    $("#agent-input").focus();
  });
});

$("#schedule-select").addEventListener("change", updateScheduleTimes);

$("#schedule-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const result = await api("/api/schedule/evaluate", {
      scheduleId: $("#schedule-select").value,
      startTime: $("#schedule-start").value,
      endTime: $("#schedule-end").value
    });
    $("#schedule-result").innerHTML = result.feasible
      ? `<div class="result-ok"><strong>可以调整</strong><br />教师与教室在该时段均空闲，可进入下一步通知流程。</div>`
      : `<div class="result-warning"><strong>发现冲突</strong><ul>${result.conflicts
          .map((item) => `<li>${escapeHtml(item.time)} · ${escapeHtml(item.reason)} · ${escapeHtml(item.courseName)}</li>`)
          .join("")}</ul><p>建议时段：${result.alternatives.map((item) => `${item.startTime}-${item.endTime}`).join("、") || "暂无"}</p></div>`;
  } catch (error) {
    $("#schedule-result").innerHTML = `<p class="result-warning">${escapeHtml(error.message)}</p>`;
  }
});

$("#feedback-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const result = await api("/api/feedback", {
      studentId: $("#feedback-student").value,
      courseName: $("#feedback-course").value,
      rating: Number($("#feedback-rating").value),
      keywords: $("#feedback-keywords").value.split(/[,，]/).map((item) => item.trim())
    });
    $("#feedback-result").innerHTML = `
      <strong>${escapeHtml(result.subject)}</strong>
      <p>${escapeHtml(result.body)}</p>
      <span class="status">需教师复核后发送</span>
    `;
  } catch (error) {
    $("#feedback-result").innerHTML = `<p class="result-warning">${escapeHtml(error.message)}</p>`;
  }
});

api("/api/overview")
  .then(renderOverview)
  .catch((error) => {
    $("#metrics").innerHTML = `<p class="result-warning">页面加载失败：${escapeHtml(error.message)}</p>`;
  });
