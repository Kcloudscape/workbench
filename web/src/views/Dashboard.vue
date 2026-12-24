<template>
  <div>
    <div class="row-between page-head anim-rise">
      <div>
        <h1 class="page-title">项目空间</h1>
        <p class="page-sub">项目状态、今日简报与跨项目动态，一屏掌握</p>
      </div>
      <button class="btn primary" @click="openProjectModal()">+ 新建项目</button>
    </div>

    <!-- 英雄区：首屏唯一重心 -->
    <section class="hero anim-rise" style="--d:1;">
      <div>
        <div class="hero-day">{{ dayNum }}</div>
        <div class="hero-what">{{ weekLabel }} · {{ greeting }}</div>
      </div>
      <div class="hero-side">
        <div class="small muted" v-if="checkin.checkedToday">已打卡 · 连续 {{ checkin.streak }} 天</div>
        <div class="small muted" v-else>打卡自动生成昨日日报</div>
        <button class="btn primary" :class="{ 'btn-done': checkin.checkedToday }" :disabled="checkin.checkedToday || checkinLoading" @click="doCheckin">
          {{ checkin.checkedToday ? '✓ 今日已打卡' : '打卡' }}
        </button>
      </div>
    </section>

    <div class="dash-mid" :class="{ single: !hasBrief }">
    <!-- 晨间简报 -->
    <section v-if="hasBrief" class="card brief anim-rise" style="--d:2;" aria-label="今日简报">
      <div class="brief-head">
        <span style="font-weight:500;font-size:14px;">今日简报</span>
        <span class="small muted">{{ briefing.date }} · 连续打卡 {{ briefing.streak }} 天</span>
        <span class="small muted brief-week">本周 {{ briefing.weekLogs ?? 0 }} 条改动 · 完成 {{ briefing.weekTodosDone ?? 0 }} 项待办</span>
      </div>
      <div class="brief-body">
        <div v-if="briefing.yesterdayReport" class="brief-item clickable" @click="$router.push('/reports')">
          <span class="brief-badge">日报</span>
          <div>
            <div class="brief-main">{{ briefing.yesterdayReport.title }}</div>
            <div class="small muted">
              {{ briefing.yesterdayReport.source_count }} 条改动<template v-if="briefing.yesterdayProjects.length"> · {{ briefing.yesterdayProjects.join(' / ') }}</template>
            </div>
          </div>
        </div>
        <div class="brief-item clickable" @click="$router.push('/todos')">
          <span class="brief-badge warn">待办</span>
          <div>
            <div class="brief-main">今日到期 / 逾期 {{ briefing.todayTodos }} 项</div>
            <div v-if="briefing.dueSoon.length" class="small muted">
              {{ briefing.dueSoon.slice(0, 2).map(d => `${d.content}（${d.due_date}）`).join('；') }}
            </div>
          </div>
        </div>
        <div v-if="briefing.newsToday || briefing.newsLatest" class="brief-item clickable" @click="$router.push('/news')">
          <span class="brief-badge info">资讯</span>
          <div>
            <div class="brief-main">
              今日新增 {{ briefing.newsToday || 0 }} 条资讯<template v-if="briefing.newsLatest"> · {{ briefing.newsLatest.title.slice(0, 24) }}{{ briefing.newsLatest.title.length > 24 ? '…' : '' }}</template>
            </div>
            <div class="small muted">科技新闻 / 行业快报 / 活动资讯 · 点击查看资讯快报</div>
          </div>
        </div>
        <div v-if="briefing.lastWeekReport" class="brief-item clickable" @click="$router.push('/reports')">
          <span class="brief-badge">周报</span>
          <div>
            <div class="brief-main">上周回顾：{{ briefing.lastWeekReport.title }}</div>
            <div class="small muted">{{ briefing.lastWeekReport.source_count }} 条改动 · 点击到报告中心查看</div>
          </div>
        </div>
      </div>
    </section>

    <!-- 活跃热力图 -->
    <section class="card heat-card anim-rise" style="--d:3;" aria-label="活跃热力图">
      <div class="row-between" style="margin-bottom:12px;">
        <div style="font-weight:500;font-size:14px;">活跃热力 <span class="small muted" style="margin-left:6px;">近一年 {{ heatTotal }} 条改动 · 活跃 {{ heatActiveDays }} 天</span></div>
        <div class="hm-legend small muted">少
          <span v-for="i in 5" :key="i" class="hm-cell" :class="'lv' + (i - 1)" style="width:11px;height:11px;border-radius:3px;display:inline-block;"></span>
        多</div>
      </div>
      <div class="hm-wrap">
        <div class="hm-inner">
          <div class="hm-months">
            <span v-for="m in heatMonths" :key="m.col" class="hm-month" :style="{ gridColumn: m.col }">{{ m.label }}</span>
          </div>
          <div class="hm-grid">
            <span v-for="c in heatCells" :key="c.key" class="hm-cell" :class="[c.future ? 'hf' : 'lv' + heatLevel(c.count)]" :title="c.label"></span>
          </div>
        </div>
      </div>
    </section>
    </div>

    <!-- 统计横带 -->
    <section class="statstrip anim-rise" style="--d:4;" aria-label="数据概览">
      <div v-for="s in statItems" :key="s.label" class="stat">
        <div class="stat-num">{{ s.value }}</div>
        <div class="stat-label">{{ s.label }}</div>
      </div>
    </section>

    <div class="proj-grid">
      <div v-for="(p, i) in projects" :key="p.id" class="card project-card anim-rise" :style="{ '--d': i + 5 }"
        style="cursor:pointer;margin-bottom:0;" @click="openDetail(p)">
        <div class="row-between" style="margin-bottom:8px;">
          <div style="font-weight:500;font-size:15px;">{{ p.name }}</div>
          <span class="tag" :class="statusClass(p.status)">{{ p.status }}</span>
        </div>
        <div class="small muted" style="margin-bottom:10px;">{{ p.description || '暂无描述' }}</div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
          <div class="progress-track" style="flex:1;"><div class="progress-fill" :style="{ width: p.progress + '%' }"></div></div>
          <span class="small muted" style="font-variant-numeric:tabular-nums;">{{ p.progress }}%</span>
        </div>
        <div class="small muted">
          {{ p.latest_log_date ? `${p.latest_log_date} · ${p.latest_log_title}` : '暂无改动记录' }}
          <span style="float:right;">{{ p.log_count }} 条记录</span>
        </div>
        <div v-if="p.milestone_total || p.open_todos || staleDays(p) >= 7" class="pc-meta">
          <span v-if="p.milestone_total" class="pc-chip">里程碑 {{ p.milestone_done }}/{{ p.milestone_total }}</span>
          <span v-if="p.open_todos" class="pc-chip">待办 {{ p.open_todos }}</span>
          <span v-if="p.latest_log_date && staleDays(p) >= 7" class="pc-chip stale">{{ staleDays(p) }} 天未更新</span>
        </div>
      </div>
    </div>
    <div v-if="!projects.length" class="card empty">还没有项目，点右上角"新建项目"开始</div>

    <!-- 工作台两栏：动态与快捷入口 / 进行中待办 -->
    <div class="dash-two">
      <div class="dash-col">
        <!-- 最近动态 -->
        <section class="card dash-card anim-rise" style="--d:5;">
          <div class="row-between" style="margin-bottom:8px;">
            <div class="sec-head">最近动态 <span class="small muted">跨项目改动记录</span></div>
          </div>
          <div v-if="recentLogs.length" class="feed-list">
            <div v-for="l in recentLogs" :key="l.id" class="feed-item" @click="openProjectById(l.project_id)">
              <span class="feed-date">{{ (l.log_date || '').slice(5) }}</span>
              <span class="feed-dot" :class="typeClass(l.type)"></span>
              <span class="feed-title">{{ l.title }}</span>
              <span class="mini-tag">{{ l.project_name }}</span>
            </div>
          </div>
          <div v-else class="empty small" style="padding:16px 0;">还没有改动记录</div>
        </section>

        <!-- 快捷入口 -->
        <section class="card dash-card anim-rise" style="--d:6;">
          <div class="row-between" style="margin-bottom:8px;">
            <div class="sec-head">快捷入口 <span class="small muted">常用链接，一点直达</span></div>
            <button class="linklike" @click="linkFormOpen = !linkFormOpen">{{ linkFormOpen ? '收起' : '＋ 添加' }}</button>
          </div>
          <div v-if="linkFormOpen" class="quick-add" style="margin-bottom:10px;">
            <input v-model="linkForm.title" placeholder="名称（可选，如 仓库）" />
            <input v-model="linkForm.url" placeholder="链接地址，如 gitee.com/..." @keyup.enter="addQuickLink" />
            <button class="btn small primary" @click="addQuickLink">保存</button>
          </div>
          <div v-if="quickLinks.length" class="quick-grid">
            <a v-for="l in quickLinks" :key="l.id" class="quick-link" :href="l.url" target="_blank" rel="noopener noreferrer">
              <span class="quick-link-title">{{ l.title }}</span>
              <span class="quick-link-host">{{ hostOf(l.url) }}</span>
              <button class="quick-del" title="删除" @click.prevent="removeQuickLink(l)">✕</button>
            </a>
          </div>
          <div v-else class="empty small" style="padding:14px 0;">还没有快捷入口，点右上"＋ 添加"放几个常用链接（仓库、文档、环境）</div>
        </section>
      </div>

      <div class="dash-col">
        <!-- 进行中待办 -->
        <section class="card dash-card anim-rise" style="--d:6;">
          <div class="row-between" style="margin-bottom:8px;">
            <div class="sec-head">进行中待办 <span class="small muted">{{ activeTodos.length }} 项</span></div>
            <router-link to="/todos" class="small muted dash-link">全部 →</router-link>
          </div>
          <div v-if="topTodos.length" class="mini-todos">
            <div v-for="t in topTodos" :key="t.id" class="mini-todo">
              <button class="todo-check" title="标记完成" @click="completeTodo(t)"></button>
              <div class="mini-todo-main">
                <div class="todo-text">{{ t.content }}</div>
                <div class="todo-meta">
                  <span v-if="t.project_name" class="mini-tag">{{ t.project_name }}</span>
                  <span v-if="t.due_date" class="todo-due" :class="{ late: t.due_date < today }">{{ dueLabel(t) }}</span>
                  <span v-for="tag in tagList(t.tags)" :key="tag" class="tag-chip">#{{ tag }}</span>
                </div>
              </div>
            </div>
          </div>
          <div v-else class="empty small" style="padding:16px 0;">没有进行中的待办</div>
        </section>
      </div>
    </div>

    <!-- 新建/编辑项目 -->
    <Transition name="fade">
      <div v-if="showProjectModal" class="modal-mask" @click.self="showProjectModal = false">
        <div class="modal pop">
          <h3>{{ editingProject ? '编辑项目' : '新建项目' }}</h3>
          <div class="field"><label>项目名称</label><input v-model="projectForm.name" placeholder="如：xx1项目" /></div>
          <div class="form-row" style="margin-bottom:12px;">
            <div class="field" style="flex:1 1 200px;margin-bottom:0;"><label>状态</label>
              <SelectMenu v-model="projectForm.status" :options="statusOptions" style="width:100%;" />
            </div>
            <div class="field" style="flex:0 0 120px;margin-bottom:0;"><label>进度 %</label><input type="number" min="0" max="100" v-model.number="projectForm.progress" /></div>
          </div>
          <div class="small muted" style="margin:-4px 0 12px;">在项目里添加里程碑后，进度会按里程碑完成比例自动计算</div>
          <div class="field"><label>描述</label><textarea v-model="projectForm.description" rows="2" placeholder="一句话说明项目定位"></textarea></div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn" @click="showProjectModal = false">取消</button>
            <button class="btn primary" @click="saveProject">保存</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 项目详情抽屉（项目工作台） -->
    <Transition name="fade">
      <div v-if="detailProject" class="slide-mask" @click="closeDetail"></div>
    </Transition>
    <Transition name="drawer">
      <div v-if="detailProject" class="slide-panel">
        <!-- 头部：名称 + 状态 + 关闭 -->
        <header class="dw-head">
          <div style="min-width:0;">
            <div class="dw-title-row">
              <h3 class="dw-title">{{ detailProject.name }}</h3>
              <span class="tag" :class="statusClass(detailProject.status)">{{ detailProject.status }}</span>
              <span v-if="detailProject.latest_log_date && staleDays(detailProject) >= 7" class="pc-chip stale">{{ staleDays(detailProject) }} 天未更新</span>
            </div>
            <p class="dw-desc">{{ detailProject.description || '暂无描述' }}</p>
          </div>
          <button class="icon-btn" @click="closeDetail" aria-label="关闭">✕</button>
        </header>

        <!-- 进度 + 速览 -->
        <section class="dw-meta">
          <div class="dw-progress">
            <div class="row-between small" style="margin-bottom:6px;">
              <span class="muted">项目进度 <span v-if="ws && ws.milestones.length" class="dw-auto-hint">由里程碑自动计算</span></span>
              <span class="dw-pct">{{ detailProject.progress }}%</span>
            </div>
            <div class="progress-track" style="height:6px;"><div class="progress-fill" :style="{ width: detailProject.progress + '%' }"></div></div>
          </div>
          <div class="dw-stats">
            <div class="dw-stat"><div class="dw-stat-num">{{ ws ? ws.logs.length : (detailProject.log_count ?? 0) }}</div><div class="dw-stat-label">改动记录</div></div>
            <div class="dw-stat"><div class="dw-stat-num">{{ ws ? ws.todos.filter(t => !t.done).length : (detailProject.open_todos ?? 0) }}</div><div class="dw-stat-label">进行中待办</div></div>
            <div class="dw-stat">
              <div class="dw-stat-num" :class="{ 'dw-stat-sm': !(ws && ws.milestones.length) }">
                {{ ws && ws.milestones.length ? ws.milestones.filter(m => m.done).length + '/' + ws.milestones.length : (detailProject.latest_log_date || '—') }}
              </div>
              <div class="dw-stat-label">{{ ws && ws.milestones.length ? '里程碑' : '最近动态' }}</div>
            </div>
          </div>
        </section>

        <!-- 分页签 -->
        <nav class="dw-tabs" aria-label="项目工作台视图">
          <button v-for="t in drawerTabs" :key="t.key" class="dw-tab" :class="{ on: drawerTab === t.key }" @click="drawerTab = t.key">
            {{ t.label }}<span v-if="t.count !== null" class="dw-tab-count">{{ t.count }}</span>
          </button>
        </nav>

        <div class="dw-pane hide-sb">
          <!-- 时间线 -->
          <template v-if="drawerTab === 'timeline'">
            <section class="dw-form-sec">
              <button class="dw-form-toggle" @click="formOpen = !formOpen">
                <span>{{ formOpen ? '收起录入' : '＋ 新增改动记录' }}</span>
                <span class="dw-toggle-arrow" :class="{ open: formOpen }">▾</span>
              </button>
              <div v-show="formOpen" class="dw-form-body">
                <div class="form-row" style="margin-bottom:10px;align-items:center;">
                  <DatePicker v-model="logForm.log_date" noMax style="flex:0 0 150px;" />
                  <div class="seg" style="flex:1 1 240px;margin-bottom:0;">
                    <button v-for="t in LOG_TYPES" :key="t" class="seg-btn" :class="{ on: logForm.type === t }"
                      style="font-size:12px;padding:5px 0;" @click="logForm.type = t">{{ t }}</button>
                  </div>
                </div>
                <div class="field" style="margin-bottom:8px;"><input v-model="logForm.title" placeholder="做了什么，如：xx功能建设" @keyup.enter="saveLog" /></div>
                <textarea v-model="logForm.content" rows="2" placeholder="补充细节（可选）" style="margin-bottom:10px;"></textarea>
                <div style="display:flex;justify-content:flex-end;">
                  <button class="btn primary small" @click="saveLog">添加记录</button>
                </div>
              </div>
            </section>

            <div v-for="g in detailTimeline" :key="g.date" class="tl-group">
              <div class="tl-date"><span class="tl-date-text">{{ g.date }}</span><span class="tl-date-count">{{ g.items.length }} 条</span></div>
              <div class="tl-list">
                <div v-for="item in g.items" :key="item.id" class="tl-item">
                  <span class="tl-dot" :class="typeClass(item.type)"></span>
                  <div class="tl-body">
                    <div class="tl-item-head">
                      <span class="tl-title">{{ item.title }}</span>
                      <span class="tl-type" :class="typeClass(item.type)">{{ item.type }}</span>
                    </div>
                    <div class="small muted" v-if="item.content">{{ item.content }}</div>
                  </div>
                  <button class="tl-del" @click="removeLog(item)">删除</button>
                </div>
              </div>
            </div>
            <div v-if="!detailTimeline.length" class="empty" style="padding:20px 0;">该项目还没有改动记录</div>
          </template>

          <!-- 待办 -->
          <template v-else-if="drawerTab === 'todos'">
            <div class="dw-addrow">
              <input v-model="newTodo" placeholder="给这个项目加个待办，回车保存" @keyup.enter="addProjectTodo" />
              <button class="btn small primary" @click="addProjectTodo">添加</button>
            </div>
            <div v-if="ws && ws.todos.length" class="dw-list">
              <div v-for="t in ws.todos" :key="t.id" class="dw-row" :class="{ done: t.done }">
                <button class="todo-check" :class="{ on: t.done }" :title="t.done ? '标记未完成' : '完成'" @click="toggleProjectTodo(t)">{{ t.done ? '✓' : '' }}</button>
                <div class="dw-row-main">
                  <div class="dw-row-title">{{ t.content }}</div>
                  <div class="todo-meta">
                    <span v-if="t.due_date" class="todo-due" :class="{ late: !t.done && t.due_date < today }">{{ t.done ? t.due_date : dueLabel(t) }}</span>
                    <span v-for="tag in tagList(t.tags)" :key="tag" class="tag-chip">#{{ tag }}</span>
                    <span v-if="t.repeat" class="tag-chip">↻ {{ repeatLabel(t.repeat) }}</span>
                  </div>
                </div>
                <button class="dw-del" @click="removeProjectTodo(t)">删除</button>
              </div>
            </div>
            <div v-else class="empty" style="padding:20px 0;">该项目还没有待办</div>
          </template>

          <!-- 里程碑 -->
          <template v-else-if="drawerTab === 'milestones'">
            <div class="dw-addrow">
              <input v-model="newMilestone" placeholder="添加里程碑 / 阶段目标，回车保存" @keyup.enter="addMilestone" />
              <button class="btn small primary" @click="addMilestone">添加</button>
            </div>
            <p class="small muted" style="margin-bottom:12px;">勾选完成会自动按里程碑完成比例计算项目进度（当前 {{ milestonePct }}%）</p>
            <div v-if="ws && ws.milestones.length" class="dw-list">
              <div v-for="m in ws.milestones" :key="m.id" class="dw-row">
                <button class="todo-check" :class="{ on: m.done }" :title="m.done ? '标记未完成' : '完成'" @click="toggleMilestone(m)">{{ m.done ? '✓' : '' }}</button>
                <div class="dw-row-main">
                  <div class="dw-row-title" :class="{ strike: m.done }">{{ m.title }}</div>
                  <div v-if="m.done && m.done_date" class="small muted">完成于 {{ m.done_date }}</div>
                </div>
                <button class="dw-del" @click="removeMilestone(m)">删除</button>
              </div>
            </div>
            <div v-else class="empty" style="padding:20px 0;">还没有里程碑，按阶段拆几条，进度就不用估了</div>
          </template>

          <!-- 便签 -->
          <template v-else-if="drawerTab === 'notes'">
            <div class="dw-addblock">
              <textarea v-model="newNote" rows="2" placeholder="给这个项目记一条便签…"></textarea>
              <div style="display:flex;justify-content:flex-end;margin-top:8px;">
                <button class="btn small primary" @click="addProjectNote">添加便签</button>
              </div>
            </div>
            <div v-if="ws && ws.notes.length" class="dw-list">
              <div v-for="n in ws.notes" :key="n.id" class="dw-note">
                <div class="dw-note-body">{{ n.content }}</div>
                <div class="dw-note-foot">
                  <span>{{ fmtTime(n.updated_at) }}</span>
                  <div class="dw-note-acts">
                    <span v-for="tag in tagList(n.tags)" :key="tag" class="tag-chip">#{{ tag }}</span>
                    <button class="dw-del" @click="removeProjectNote(n)">删除</button>
                  </div>
                </div>
              </div>
            </div>
            <div v-else class="empty" style="padding:20px 0;">还没有关联便签</div>
          </template>

          <!-- 资料 -->
          <template v-else-if="drawerTab === 'links'">
            <div class="quick-add" style="margin-bottom:12px;">
              <input v-model="wsLink.title" placeholder="名称（可选）" />
              <input v-model="wsLink.url" placeholder="链接地址" @keyup.enter="addWsLink" />
              <button class="btn small primary" @click="addWsLink">添加</button>
            </div>
            <div v-if="ws && ws.links.length" class="dw-list">
              <div v-for="l in ws.links" :key="l.id" class="dw-link">
                <div class="dw-row-main">
                  <a v-if="l.url" class="dw-link-title" :href="l.url" target="_blank" rel="noopener noreferrer">{{ l.title }}</a>
                  <span v-else class="dw-link-title">{{ l.title }}</span>
                  <div v-if="l.summary" class="small muted dw-link-sum">{{ l.summary }}</div>
                  <div class="dw-link-meta">
                    <span class="tag-chip">{{ l.kind === 'inbox' ? '收集资料' : '快捷链接' }}</span>
                    <span v-if="l.url" class="small muted">{{ hostOf(l.url) }}</span>
                  </div>
                </div>
                <button class="dw-del" @click="removeWsLink(l)">删除</button>
              </div>
            </div>
            <div v-else class="empty" style="padding:20px 0;">还没有资料或链接，可从收集箱把资料归属到本项目</div>
          </template>

          <!-- 报告 -->
          <template v-else>
            <div v-if="ws && ws.reports.length" class="dw-list">
              <div v-for="r in ws.reports" :key="r.id" class="dw-row clickable" @click="goReports">
                <div class="dw-row-main">
                  <div class="dw-row-title">{{ r.title }}</div>
                  <div class="small muted">{{ r.period_key }} · 生成于 {{ r.generated_at }}</div>
                </div>
              </div>
            </div>
            <div v-else class="empty" style="padding:20px 0;">还没有包含该项目记录的报告</div>
          </template>
        </div>

        <!-- 底栏：操作按钮右下角 -->
        <footer class="dw-foot">
          <button class="btn small" @click="openProjectModal(detailProject)">编辑项目</button>
          <button class="btn small danger" @click="removeProject(detailProject)">删除</button>
        </footer>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { api, STATUSES, LOG_TYPES, todayStr } from '../api';
import SelectMenu from '../components/SelectMenu.vue';
import DatePicker from '../components/DatePicker.vue';

const router = useRouter();
const today = todayStr();

const projects = ref([]);
const stats = ref({});
const checkin = reactive({ checkedToday: false, streak: 0 });
const checkinLoading = ref(false);
const showProjectModal = ref(false);
const editingProject = ref(null);
const projectForm = reactive({ name: '', status: '建设中', progress: 0, description: '' });
const detailProject = ref(null);
const ws = ref(null);
const detailLogs = computed(() => ws.value?.logs || []);
const formOpen = ref(false);
const logForm = reactive({ log_date: todayStr(), type: '功能建设', title: '', content: '' });
const heatmap = ref([]);
const briefing = ref(null);

const recentLogs = ref([]);
const activeTodos = ref([]);
const quickLinks = ref([]);
const linkFormOpen = ref(false);
const linkForm = reactive({ title: '', url: '' });

// 抽屉内各页签状态
const drawerTab = ref('timeline');
const newTodo = ref('');
const newMilestone = ref('');
const newNote = ref('');
const wsLink = reactive({ title: '', url: '' });

const hasBrief = computed(() => {
  const b = briefing.value;
  if (!b) return false;
  return !!(b.yesterdayReport || b.todayTodos > 0 || b.dueSoon?.length || b.newsToday > 0 || b.newsLatest || b.lastWeekReport);
});

const statItems = computed(() => [
  { label: '所有项目', value: stats.value.projectCount ?? 0 },
  { label: '建设中', value: stats.value.buildingCount ?? 0 },
  { label: '本月记录', value: stats.value.monthLogs ?? 0 },
  { label: '累计记录', value: stats.value.logCount ?? 0 },
  { label: '已生成报告', value: stats.value.reportCount ?? 0 }
]);

const statusOptions = STATUSES.map(s => ({ value: s, label: s }));

const now = new Date();
const dayNum = computed(() => `${now.getMonth() + 1}月${now.getDate()}日`);
const weekLabel = computed(() => '周' + '日一二三四五六'[now.getDay()]);
const greeting = computed(() => {
  const h = now.getHours();
  if (h < 6) return '夜深了，注意休息';
  if (h < 12) return '上午好，今天也要顺利';
  if (h < 14) return '午间愉快';
  if (h < 18) return '下午好，稳步推进';
  return '晚上好，收尾明天见';
});

const topTodos = computed(() => activeTodos.value.slice(0, 5));
const milestonePct = computed(() => {
  const list = ws.value?.milestones || [];
  if (!list.length) return 0;
  return Math.round((list.filter(m => m.done).length / list.length) * 100);
});

const drawerTabs = computed(() => {
  const w = ws.value;
  if (!w) {
    return [
      { key: 'timeline', label: '时间线', count: detailProject.value?.log_count ?? null },
      { key: 'todos', label: '待办', count: null },
      { key: 'milestones', label: '里程碑', count: null },
      { key: 'notes', label: '便签', count: null },
      { key: 'links', label: '资料', count: null },
      { key: 'reports', label: '报告', count: null }
    ];
  }
  return [
    { key: 'timeline', label: '时间线', count: w.logs.length },
    { key: 'todos', label: '待办', count: w.todos.filter(t => !t.done).length },
    { key: 'milestones', label: '里程碑', count: w.milestones.length },
    { key: 'notes', label: '便签', count: w.notes.length },
    { key: 'links', label: '资料', count: w.links.length },
    { key: 'reports', label: '报告', count: w.reports.length }
  ];
});

const detailTimeline = computed(() => {
  const map = new Map();
  for (const it of detailLogs.value) {
    if (!map.has(it.log_date)) map.set(it.log_date, []);
    map.get(it.log_date).push(it);
  }
  return [...map.entries()].sort((a, b) => b[0] < a[0] ? -1 : 1).map(([date, items]) => ({ date, items }));
});

// ---------- 热力图（近一年，按周对齐到周日） ----------
const heatMap = computed(() => new Map(heatmap.value.map(d => [d.date, d.count])));
const heatTotal = computed(() => heatmap.value.reduce((s, d) => s + d.count, 0));
const heatActiveDays = computed(() => heatmap.value.filter(d => d.count > 0).length);

function fmtDate(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

const heatData = computed(() => {
  const t = new Date();
  t.setHours(23, 59, 59, 0);
  const start = new Date(t);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - start.getDay()); // 对齐到周日
  const cells = [];
  const months = [];
  const cur = new Date(start);
  let lastMonth = -1;
  let col = 0;
  while (cur <= t) {
    for (let i = 0; i < 7; i++) {
      const d = new Date(cur);
      const key = fmtDate(d);
      const future = d > t;
      cells.push({
        key,
        count: future ? null : (heatMap.value.get(key) || 0),
        future,
        label: future ? '' : `${key}${heatMap.value.get(key) ? ` · ${heatMap.value.get(key)} 条改动` : ' · 无改动'}`
      });
      cur.setDate(cur.getDate() + 1);
    }
    const colStart = new Date(cur);
    colStart.setDate(colStart.getDate() - 7);
    const m = colStart.getMonth();
    if (m !== lastMonth) months.push({ label: `${m + 1}月`, col: col + 1 });
    lastMonth = m;
    col++;
  }
  return { cells, months };
});

const heatCells = computed(() => heatData.value.cells);
const heatMonths = computed(() => heatData.value.months);

function heatLevel(c) {
  if (!c) return 0;
  if (c <= 1) return 1;
  if (c <= 3) return 2;
  if (c <= 5) return 3;
  return 4;
}

function statusClass(s) {
  return { '建设中': 's-building', '修改中': 's-modifying', '已完成': 's-done', '暂停': 's-paused' }[s] || 's-paused';
}
function typeClass(t) {
  return { '功能建设': 't1', '功能修改': 't2', '缺陷修复': 't3', '优化重构': 't4', '其他': 't5' }[t] || 't5';
}
function tagList(tags) {
  return String(tags || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
}
function repeatLabel(r) {
  return { daily: '每天', weekly: '每周', monthly: '每月' }[r] || '';
}
function fmtTime(s) {
  return (s || '').replace('T', ' ').slice(0, 16);
}
function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url || ''; }
}
function staleDays(p) {
  if (!p || !p.latest_log_date) return 0;
  const diff = Math.round((new Date(today + 'T00:00:00') - new Date(p.latest_log_date + 'T00:00:00')) / 86400000);
  return Math.max(0, diff);
}
function dueLabel(t) {
  if (!t.due_date) return '';
  const diff = Math.round((new Date(t.due_date + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
  if (diff === 0) return '今天到期';
  if (diff === 1) return '明天到期';
  if (diff < 0) return `逾期 ${-diff} 天`;
  return `${t.due_date} 到期`;
}

async function loadAll() {
  const [projectsRes, statsRes, heatRes, logsRes, todosRes, linksRes] = await Promise.all([
    api.get('/api/projects'),
    api.get('/api/stats/overview'),
    api.get('/api/heatmap'),
    api.get('/api/logs?limit=10'),
    api.get('/api/todos?done=0'),
    api.get('/api/links?scope=global&kind=quick')
  ]);
  projects.value = Array.isArray(projectsRes) ? projectsRes : [];
  stats.value = statsRes || {};
  heatmap.value = Array.isArray(heatRes?.days) ? heatRes.days : [];
  recentLogs.value = Array.isArray(logsRes) ? logsRes.slice(0, 8) : [];
  activeTodos.value = Array.isArray(todosRes) ? todosRes : [];
  quickLinks.value = Array.isArray(linksRes) ? linksRes : [];
  Object.assign(checkin, await api.get('/api/checkins'));
  try { briefing.value = await api.get('/api/briefing'); } catch { /* 简报不可用时隐藏卡片 */ }
}

// ---------- 驾驶舱：快捷入口 / 待办 / 动态 ----------
async function addQuickLink() {
  if (!linkForm.url.trim()) return alert('请填写链接地址');
  try {
    await api.post('/api/links', { title: linkForm.title, url: linkForm.url });
    linkForm.title = '';
    linkForm.url = '';
    linkFormOpen.value = false;
    await loadAll();
  } catch (e) { alert(e.message); }
}

async function removeQuickLink(l) {
  if (!confirm(`删除快捷入口「${l.title}」？`)) return;
  await api.del(`/api/links/${l.id}`);
  await loadAll();
}

async function completeTodo(t) {
  await api.put(`/api/todos/${t.id}`, { done: 1 });
  await loadAll();
}

function openProjectById(id) {
  const p = projects.value.find(x => x.id === id);
  if (p) openDetail(p);
}

// ---------- 项目工作台抽屉 ----------
async function reloadWorkspace() {
  if (!detailProject.value) return;
  const data = await api.get(`/api/projects/${detailProject.value.id}/workspace`);
  ws.value = data;
  detailProject.value = data.project;
}

async function openDetail(p) {
  detailProject.value = p;
  ws.value = null;
  drawerTab.value = 'timeline';
  formOpen.value = false;
  newTodo.value = '';
  newMilestone.value = '';
  newNote.value = '';
  wsLink.title = '';
  wsLink.url = '';
  await reloadWorkspace();
}

function closeDetail() {
  detailProject.value = null;
  ws.value = null;
}

function goReports() {
  closeDetail();
  router.push('/reports');
}

function openProjectModal(p = null) {
  editingProject.value = p;
  Object.assign(projectForm, p
    ? { name: p.name, status: p.status, progress: p.progress, description: p.description }
    : { name: '', status: '建设中', progress: 0, description: '' });
  showProjectModal.value = true;
}

async function saveProject() {
  if (!projectForm.name.trim()) return alert('请填写项目名称');
  if (editingProject.value) {
    await api.put(`/api/projects/${editingProject.value.id}`, { ...projectForm });
  } else {
    await api.post('/api/projects', { ...projectForm });
  }
  showProjectModal.value = false;
  await loadAll();
  if (detailProject.value && editingProject.value && detailProject.value.id === editingProject.value.id) {
    await reloadWorkspace();
  }
}

async function removeProject(p) {
  if (!confirm(`确定删除项目「${p.name}」？其全部改动记录、里程碑会一并删除。`)) return;
  await api.del(`/api/projects/${p.id}`);
  closeDetail();
  await loadAll();
}

async function saveLog() {
  if (!logForm.title.trim()) return alert('请填写记录内容');
  await api.post('/api/logs', { project_id: detailProject.value.id, ...logForm });
  logForm.title = '';
  logForm.content = '';
  await reloadWorkspace();
  await loadAll();
}

async function removeLog(item) {
  if (!confirm('删除这条记录？')) return;
  await api.del(`/api/logs/${item.id}`);
  await reloadWorkspace();
  await loadAll();
}

async function addProjectTodo() {
  if (!newTodo.value.trim()) return;
  await api.post('/api/todos', { content: newTodo.value, project_id: detailProject.value.id });
  newTodo.value = '';
  await reloadWorkspace();
  await loadAll();
}

async function toggleProjectTodo(t) {
  await api.put(`/api/todos/${t.id}`, { done: t.done ? 0 : 1 });
  await reloadWorkspace();
  await loadAll();
}

async function removeProjectTodo(t) {
  if (!confirm(`删除待办「${t.content}」？`)) return;
  await api.del(`/api/todos/${t.id}`);
  await reloadWorkspace();
  await loadAll();
}

async function addMilestone() {
  if (!newMilestone.value.trim()) return;
  await api.post('/api/milestones', { project_id: detailProject.value.id, title: newMilestone.value });
  newMilestone.value = '';
  await reloadWorkspace();
  await loadAll();
}

async function toggleMilestone(m) {
  await api.put(`/api/milestones/${m.id}`, { done: m.done ? 0 : 1 });
  await reloadWorkspace();
  await loadAll();
}

async function removeMilestone(m) {
  if (!confirm(`删除里程碑「${m.title}」？`)) return;
  await api.del(`/api/milestones/${m.id}`);
  await reloadWorkspace();
  await loadAll();
}

async function addProjectNote() {
  if (!newNote.value.trim()) return;
  await api.post('/api/notes', { content: newNote.value, project_id: detailProject.value.id });
  newNote.value = '';
  await reloadWorkspace();
}

async function removeProjectNote(n) {
  if (!confirm('删除这条便签？会进入便签回收站。')) return;
  await api.del(`/api/notes/${n.id}`);
  await reloadWorkspace();
}

async function addWsLink() {
  if (!wsLink.url.trim()) return alert('请填写链接地址');
  try {
    await api.post('/api/links', { title: wsLink.title, url: wsLink.url, project_id: detailProject.value.id });
    wsLink.title = '';
    wsLink.url = '';
    await reloadWorkspace();
  } catch (e) { alert(e.message); }
}

async function removeWsLink(l) {
  if (!confirm(`删除「${l.title}」？`)) return;
  await api.del(`/api/links/${l.id}`);
  await reloadWorkspace();
}

async function doCheckin() {
  checkinLoading.value = true;
  try {
    const r = await api.post('/api/checkin');
    checkin.checkedToday = true;
    checkin.streak = r.streak;
    alert(`打卡成功，连续 ${r.streak} 天。昨日日报已${r.yesterdayReport ? '生成/更新' : '就绪'}，可到报告中心查看。`);
  } finally {
    checkinLoading.value = false;
  }
}

onMounted(loadAll);
</script>
