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
        <div style="font-weight:500;font-size:14px;">活跃热力 <span class="small muted" style="margin-left:6px;">近一年 {{ heatTotal }} 条改动 · 活跃 {{ heatActiveDays }} 天 · 点击格子查看当日记录</span></div>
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
            <button v-for="c in heatCells" :key="c.key" type="button" class="hm-cell"
              :class="[c.future ? 'hf' : 'lv' + heatLevel(c.count), { has: c.count > 0, sel: dayModal && dayModal.date === c.key }]"
              :title="c.label" :aria-label="c.label" @click="openDayLogs(c)"></button>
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
        <div class="small muted project-desc">{{ p.description || '暂无描述' }}</div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
          <div class="progress-track" style="flex:1;"><div class="progress-fill" :style="{ width: p.progress + '%' }"></div></div>
          <span class="small muted" style="font-variant-numeric:tabular-nums;">{{ p.progress }}%</span>
        </div>
        <div class="pc-latest small muted">
          <span class="pc-latest-text">{{ p.latest_log_date ? `${p.latest_log_date} · ${p.latest_log_title}` : '暂无改动记录' }}</span>
          <span class="pc-latest-count">{{ p.log_count }} 条记录</span>
        </div>
        <div class="pc-foot">
          <div v-if="p.modules && p.modules.length" class="pc-mods">
            <span v-for="m in p.modules.slice(0, 4)" :key="m.id" class="pc-mod" :title="`${m.name} · ${m.log_count} 条改动`">
              {{ m.name }}<i v-if="m.log_count">{{ m.log_count }}</i>
            </span>
            <span v-if="p.modules.length > 4" class="pc-mod more">+{{ p.modules.length - 4 }}</span>
          </div>
          <div v-if="p.milestone_total || p.open_todos || staleDays(p) >= 7" class="pc-meta">
            <span v-if="p.milestone_total" class="pc-chip">里程碑 {{ p.milestone_done }}/{{ p.milestone_total }}</span>
            <span v-if="p.open_todos" class="pc-chip">待办 {{ p.open_todos }}</span>
            <span v-if="p.latest_log_date && staleDays(p) >= 7" class="pc-chip stale">{{ staleDays(p) }} 天未更新</span>
          </div>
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
        <nav class="dw-tabs" aria-label="项目工作台视图" @wheel="onTabsWheel">
          <button v-for="t in drawerTabs" :key="t.key" class="dw-tab" :class="{ on: drawerTab === t.key }" @click="drawerTab = t.key">
            {{ t.label }}<span v-if="t.count !== null" class="dw-tab-count">{{ t.count }}</span>
          </button>
        </nav>

        <div ref="paneEl" class="dw-pane hide-sb">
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
                <div class="form-row" style="margin-bottom:8px;align-items:center;">
                  <SelectMenu v-model="logForm.module_id" :options="moduleOptions" placeholder="归属模块（可选）" style="flex:0 1 156px;" />
                  <input v-model="logForm.pages" placeholder="涉及页面（可选，逗号分隔，如 用户列表页, 编辑弹窗）" style="flex:1 1 220px;" />
                </div>
                <div class="field" style="margin-bottom:8px;"><input v-model="logForm.title" placeholder="做了什么，如：xx功能建设" @keyup.enter="saveLog" /></div>
                <textarea v-model="logForm.content" rows="2" placeholder="补充细节（可选）" style="margin-bottom:10px;"></textarea>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                  <button class="linklike small" type="button" @click="drawerTab = 'modules'">{{ (ws && ws.modules && ws.modules.length) ? '管理模块' : '＋ 先建一个模块' }}</button>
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
                      <button v-if="item.module_name" type="button" class="tl-module" title="查看该模块的页面与功能改动"
                        @click="openModule(item.module_id)">{{ item.module_name }}</button>
                      <span class="tl-type" :class="typeClass(item.type)">{{ item.type }}</span>
                    </div>
                    <div class="small muted" v-if="item.content">{{ item.content }}</div>
                    <div v-if="tagList(item.pages).length" class="tl-pages">
                      <span v-for="p in tagList(item.pages)" :key="p" class="tl-page">{{ p }}</span>
                    </div>
                  </div>
                  <button class="tl-del" @click="removeLog(item)">删除</button>
                </div>
              </div>
            </div>
            <div v-if="!detailTimeline.length" class="empty" style="padding:20px 0;">该项目还没有改动记录</div>
          </template>

          <!-- 模块：按模块看改了哪些页面与功能 -->
          <template v-else-if="drawerTab === 'modules'">
            <div class="dw-addrow">
              <input v-model="newModule" placeholder="添加模块，如：用户管理 / 订单中心，回车保存" @keyup.enter="addModule" />
              <button class="btn small primary" @click="addModule">添加</button>
            </div>
            <p class="small muted" style="margin-bottom:12px;">按业务模块归类改动记录。展开模块查看它涉及哪些页面、改了哪些功能；删除模块不会删除记录，只会取消归属。</p>
            <div v-if="moduleList.length" class="mod-list">
              <div v-for="m in moduleList" :key="m.id" class="mod-card" :class="{ open: activeModuleId === m.id }">
                <button class="mod-head" type="button" :aria-expanded="activeModuleId === m.id" @click="toggleModule(m.id)">
                  <span class="mod-arrow">▸</span>
                  <span class="mod-name">{{ m.name }}</span>
                  <span class="mod-meta">{{ m.logs.length }} 条改动<span v-if="m.pages.length"> · {{ m.pages.length }} 个页面</span></span>
                  <span v-if="m.latest" class="mod-date">{{ m.latest.slice(5) }}</span>
                </button>
                <div v-if="activeModuleId === m.id" class="mod-body">
                  <div class="mod-stats">
                    <div class="mod-stat"><b>{{ m.logs.length }}</b><span>改动记录</span></div>
                    <div class="mod-stat"><b>{{ m.pages.length }}</b><span>涉及页面</span></div>
                    <div class="mod-stat"><b>{{ m.recentCount }}</b><span>近 30 天</span></div>
                  </div>
                  <template v-if="m.pages.length">
                    <div class="mod-sec-title">改动页面</div>
                    <div class="mod-page-chips">
                      <span v-for="p in m.pages" :key="p.name" class="mod-page-chip" :title="`${p.count} 条改动涉及该页面`">{{ p.name }}<i>{{ p.count }}</i></span>
                    </div>
                  </template>
                  <div class="mod-sec-title">功能改动 <span class="small muted">按时间倒序</span></div>
                  <div v-if="m.logs.length" class="mod-logs">
                    <div v-for="l in m.logs" :key="l.id" class="mod-log">
                      <div class="mod-log-head">
                        <span class="mod-log-date">{{ (l.log_date || '').slice(5) }}</span>
                        <span class="tl-type" :class="typeClass(l.type)">{{ l.type }}</span>
                        <span class="mod-log-title">{{ l.title }}</span>
                      </div>
                      <div v-if="l.content" class="small muted">{{ l.content }}</div>
                      <div v-if="tagList(l.pages).length" class="mod-log-pages">
                        <span v-for="p in tagList(l.pages)" :key="p" class="tag-chip">{{ p }}</span>
                      </div>
                    </div>
                  </div>
                  <div v-else class="small muted">这个模块还没有改动记录</div>
                  <div v-if="renamingModuleId === m.id" class="mod-rename">
                    <input v-model="renameModuleName" placeholder="新的模块名称" @keyup.enter="saveModuleRename(m)" @keyup.esc="renamingModuleId = null" />
                    <button class="btn small primary" @click="saveModuleRename(m)">保存</button>
                    <button class="btn small" @click="renamingModuleId = null">取消</button>
                  </div>
                  <div class="mod-acts">
                    <button class="btn tiny primary" @click="logForModule(m)">＋ 记一条改动</button>
                    <button class="btn tiny" @click="startRenameModule(m)">重命名</button>
                    <button class="btn tiny danger" @click="removeModule(m)">删除模块</button>
                  </div>
                </div>
              </div>
            </div>
            <div v-else class="empty" style="padding:20px 0;">还没有模块。先添加模块，之后新增改动记录时就能选择归属，并按模块查看改动过的页面和功能</div>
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
          <template v-else-if="drawerTab === 'reports'">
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

          <!-- 运行：本机服务启停 -->
          <template v-else>
            <div class="svc-bar">
              <div class="small muted">配置项目里的前端 / 后端 / 微服务文件夹与命令，一键启动、编译、看日志</div>
              <div class="svc-bar-acts">
                <button class="btn small" @click="openServiceModal()">＋ 添加服务</button>
                <button class="btn small primary" :disabled="!services.length" @click="startAllServices">▶ 全部启动</button>
                <button class="btn small" :disabled="!services.length" @click="stopAllServices">■ 全部停止</button>
              </div>
            </div>
            <div v-if="services.length" class="svc-list">
              <div v-for="s in services" :key="s.id" class="svc-card" :class="'st-' + svcStatusKey(s)">
                <div class="svc-head">
                  <div class="svc-titleline">
                    <span class="svc-dot" :class="'st-' + svcStatusKey(s)"></span>
                    <span class="svc-name">{{ s.name }}</span>
                    <span class="svc-kind" :class="'k-' + s.kind">{{ kindLabel(s.kind) }}</span>
                    <span class="svc-state" :class="'st-' + svcStatusKey(s)">{{ svcStatusText(s) }}</span>
                  </div>
                  <div class="svc-btns">
                    <button v-if="isRunning(s) || isBusy(s)" class="btn tiny danger" @click="stopService(s)">停止</button>
                    <button v-else class="btn tiny primary" @click="startService(s)">启动</button>
                    <button class="btn tiny" :disabled="isRunning(s) || isBusy(s) || !s.build_cmd" :title="s.build_cmd ? '执行编译命令' : '未配置编译命令'" @click="buildService(s)">编译</button>
                    <button v-if="s.install_cmd" class="btn tiny" :disabled="isRunning(s) || isBusy(s)" title="仅首次或依赖变更时需要" @click="installService(s)">安装</button>
                    <button v-if="s.port" class="btn tiny" :disabled="!portOpen(s)" :title="portOpen(s) ? '在浏览器打开本机服务' : '端口尚未监听'" @click="openServiceUrl(s)">打开</button>
                    <button class="btn tiny" @click="openServiceModal(s)">编辑</button>
                    <button class="btn tiny" @click="removeService(s)">删除</button>
                  </div>
                </div>
                <div class="svc-meta small muted">
                  <span class="svc-dir" :title="s.dir">{{ s.dir }}</span>
                  <span v-if="s.port" class="svc-port" :class="{ ready: portOpen(s) }">
                    :{{ s.port }} {{ portOpen(s) ? '已就绪' : (isRunning(s) ? '等待监听' : '未监听') }}
                  </span>
                </div>
                <div class="svc-cmd small">
                  <code>{{ s.start_cmd }}</code>
                  <span v-if="s.auto_build && s.build_cmd" class="svc-flag">启动前编译</span>
                  <span v-if="s.runtime && s.runtime.pid" class="svc-pid">PID {{ s.runtime.pid }}</span>
                </div>
                <div v-if="s.runtime && s.runtime.error" class="svc-err small">{{ s.runtime.error }}</div>
                <div class="svc-logbar">
                  <button class="linklike small" @click="toggleLogs(s)">{{ logsOpen[s.id] ? '收起日志' : '查看日志' }}<template v-if="logCount(s)">（{{ logCount(s) }}）</template></button>
                  <button v-if="logsOpen[s.id]" class="linklike small muted" @click="clearServiceLogs(s)">清空</button>
                </div>
                <div v-if="logsOpen[s.id]" class="svc-logs" :ref="el => setLogEl(s.id, el)">
                  <div v-if="!serviceLogs[s.id] || !serviceLogs[s.id].length" class="svc-log-empty">暂无日志，启动服务后在这里查看输出</div>
                  <div v-for="l in (serviceLogs[s.id] || [])" :key="l.seq" class="svc-log-line" :class="'lv-' + l.level"><span class="svc-log-t">{{ l.t }}</span>{{ l.text }}</div>
                </div>
              </div>
            </div>
            <div v-else class="empty" style="padding:20px 0;">还没有配置服务。点「添加服务」，填入前端 / 后端文件夹和启动命令，就能在这里一键启停、编译、看日志</div>
          </template>
        </div>

        <!-- 底栏：操作按钮右下角 -->
        <footer class="dw-foot">
          <button class="btn small" @click="openProjectModal(detailProject)">编辑项目</button>
          <button class="btn small danger" @click="removeProject(detailProject)">删除</button>
        </footer>
      </div>
    </Transition>

    <!-- 添加 / 编辑服务 -->
    <Transition name="fade">
      <div v-if="showServiceModal" class="modal-mask" @click.self="showServiceModal = false">
        <div class="modal pop svc-modal">
          <h3>{{ editingService ? '编辑服务' : '添加服务' }}</h3>
          <div class="form-row" style="margin-bottom:12px;">
            <div class="field" style="flex:1 1 200px;margin-bottom:0;">
              <label>服务名称</label>
              <input v-model="serviceForm.name" placeholder="如：管理端前端 / 用户服务" />
            </div>
            <div class="field" style="flex:0 0 130px;margin-bottom:0;">
              <label>类型</label>
              <SelectMenu v-model="serviceForm.kind" :options="kindOptions" style="width:100%;" />
            </div>
          </div>
          <div class="field">
            <label>服务文件夹</label>
            <input v-model="serviceForm.dir" placeholder="如：E:\Projects\my-app\web" />
          </div>
          <div class="form-row" style="margin-bottom:12px;">
            <div class="field" style="flex:0 0 160px;margin-bottom:0;">
              <label>端口（可选）</label>
              <input v-model="serviceForm.port" type="number" min="1" max="65535" placeholder="如 5173" />
            </div>
            <div class="field" style="flex:1 1 200px;margin-bottom:0;">
              <label>启动命令</label>
              <input v-model="serviceForm.start_cmd" placeholder="如：npm run dev" />
            </div>
          </div>
          <div class="field">
            <label>编译命令（可选）</label>
            <input v-model="serviceForm.build_cmd" placeholder="如：npm run build / mvn -DskipTests package / go build ./..." />
          </div>
          <div class="field">
            <label>安装命令（可选）</label>
            <input v-model="serviceForm.install_cmd" placeholder="如：npm install / pip install -r requirements.txt" />
          </div>
          <label class="svc-check"><input type="checkbox" v-model="serviceForm.auto_build" /> 启动前自动执行编译命令（编译成功后才会启动）</label>
          <div class="field" style="margin-top:10px;">
            <label>环境变量（可选，每行一条 KEY=VALUE）</label>
            <textarea v-model="serviceForm.env" rows="2" placeholder="NODE_ENV=development&#10;VITE_API_BASE=http://localhost:8080"></textarea>
          </div>
          <div class="small muted" style="margin-bottom:12px;line-height:1.6;">
            命令会在所填文件夹下通过系统终端执行；请确保 node / java / go 等命令已配置到 PATH。启动顺序按列表顺序，前端/后端多个微服务可分别添加后「全部启动」。
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn" @click="showServiceModal = false">取消</button>
            <button class="btn primary" @click="saveService">保存</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 热力图点击：当日改动记录 -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="dayModal" class="modal-mask" @click.self="dayModal = null">
          <div class="modal pop day-modal">
            <div class="day-modal-head">
              <div>
                <h3 style="margin-bottom:2px;">{{ dayModal.date }} · 改动记录</h3>
                <div class="small muted">
                  共 {{ dayModal.count }} 条<template v-if="dayLogGroups.length"> · 涉及 {{ dayLogGroups.length }} 个项目</template>
                </div>
              </div>
              <button class="icon-btn" @click="dayModal = null" aria-label="关闭">✕</button>
            </div>
            <div v-if="dayModal.loading" class="empty" style="padding:18px 0;">加载中…</div>
            <div v-else-if="dayModal.error" class="empty" style="padding:18px 0;">{{ dayModal.error }}</div>
            <div v-else-if="dayLogGroups.length" class="day-groups">
              <div v-for="g in dayLogGroups" :key="g.project" class="day-group">
                <button type="button" class="day-group-head" @click="openProjectFromDay(g)">
                  <span class="day-group-name">{{ g.project }}</span>
                  <span class="day-group-n">{{ g.items.length }} 条</span>
                  <span class="day-group-go">打开项目 →</span>
                </button>
                <div v-for="l in g.items" :key="l.id" class="day-log">
                  <div class="day-log-head">
                    <span class="tl-dot" :class="typeClass(l.type)"></span>
                    <span class="day-log-title">{{ l.title }}</span>
                    <span class="tl-type" :class="typeClass(l.type)">{{ l.type }}</span>
                  </div>
                  <div v-if="l.module_name || tagList(l.pages).length" class="day-log-tags">
                    <span v-if="l.module_name" class="tl-module static">{{ l.module_name }}</span>
                    <span v-for="p in tagList(l.pages)" :key="p" class="tl-page">{{ p }}</span>
                  </div>
                  <div v-if="l.content" class="small muted day-log-content">{{ l.content }}</div>
                </div>
              </div>
            </div>
            <div v-else class="empty" style="padding:18px 0;">当日没有改动记录</div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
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
const logForm = reactive({ log_date: todayStr(), type: '功能建设', title: '', content: '', module_id: '', pages: '' });
const heatmap = ref([]);
const briefing = ref(null);
const dayModal = ref(null);
const paneEl = ref(null);

// 项目模块
const newModule = ref('');
const activeModuleId = ref(null);
const renamingModuleId = ref(null);
const renameModuleName = ref('');
const recentFrom = todayStr(-29);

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

// ---------- 项目服务运行 ----------
const services = ref([]);
const showServiceModal = ref(false);
const editingService = ref(null);
const kindOptions = [
  { value: 'frontend', label: '前端' },
  { value: 'backend', label: '后端' },
  { value: 'worker', label: '微服务' },
  { value: 'other', label: '其他' }
];
const serviceForm = reactive({
  name: '', kind: 'frontend', dir: '', port: '', start_cmd: '', build_cmd: '', install_cmd: '', auto_build: false, env: ''
});
const logsOpen = reactive({});
const serviceLogs = reactive({});
const logSeq = {};
const logEls = new Map();
let svcTimer = null;
let svcPolling = false;

function setLogEl(id, el) {
  if (el) logEls.set(Number(id), el);
  else logEls.delete(Number(id));
}
function kindLabel(k) {
  return { frontend: '前端', backend: '后端', worker: '微服务', other: '其他' }[k] || '服务';
}
function svcStatusKey(s) {
  const st = (s.runtime && s.runtime.status) || 'stopped';
  if (st === 'building') return 'building';
  if (st === 'installing') return 'installing';
  if (st === 'stopping') return 'stopping';
  if (st === 'error') return 'error';
  if (st === 'running') return 'running';
  if (st === 'exited') return 'exited';
  return 'stopped';
}
function svcStatusText(s) {
  return {
    running: '运行中', building: '编译中', installing: '安装中', stopping: '停止中',
    error: '异常', exited: '已退出', stopped: '未启动'
  }[svcStatusKey(s)] || '未启动';
}
function isRunning(s) {
  const st = s.runtime && s.runtime.status;
  return st === 'running' || st === 'stopping';
}
function isBusy(s) {
  const st = s.runtime && s.runtime.status;
  return st === 'building' || st === 'installing';
}
function portOpen(s) {
  return !!(s.runtime && s.runtime.portReady);
}
function logCount(s) {
  return serviceLogs[s.id] ? serviceLogs[s.id].length : 0;
}

async function loadServices(silent = false) {
  const p = detailProject.value;
  if (!p) return;
  try {
    const data = await api.get(`/api/projects/${p.id}/services`);
    if (!detailProject.value || detailProject.value.id !== p.id) return;
    services.value = Array.isArray(data) ? data : [];
  } catch (e) {
    if (!silent) alert(e.message);
  }
}

async function fetchServiceLogs(id, reset = false) {
  const key = String(id);
  const after = reset ? 0 : (logSeq[key] || 0);
  try {
    const res = await api.get(`/api/services/${id}/logs?after=${after}`);
    const box = logEls.get(Number(id));
    const nearBottom = !box || (box.scrollHeight - box.scrollTop - box.clientHeight < 80);
    const list = res.logs || [];
    if (reset) serviceLogs[key] = list;
    else if (list.length) serviceLogs[key] = [...(serviceLogs[key] || []), ...list].slice(-400);
    else if (!serviceLogs[key]) serviceLogs[key] = [];
    if (list.length) logSeq[key] = list[list.length - 1].seq;
    else if (reset) logSeq[key] = res.runtime ? (res.runtime.seq || 0) : 0;
    const row = services.value.find(s => s.id === Number(id));
    if (row && res.runtime) row.runtime = res.runtime;
    if (nearBottom && list.length) {
      nextTick(() => {
        const b = logEls.get(Number(id));
        if (b) b.scrollTop = b.scrollHeight;
      });
    }
  } catch { /* 保留已有日志 */ }
}

async function pollServices() {
  if (!detailProject.value || drawerTab.value !== 'services' || svcPolling) return;
  svcPolling = true;
  try {
    await loadServices(true);
    for (const key of Object.keys(logsOpen)) {
      if (!logsOpen[key]) continue;
      if (!services.value.some(s => String(s.id) === key)) continue;
      await fetchServiceLogs(key, false);
    }
  } finally {
    svcPolling = false;
  }
}
function startSvcPolling() {
  stopSvcPolling();
  svcTimer = setInterval(pollServices, 1500);
}
function stopSvcPolling() {
  if (svcTimer) { clearInterval(svcTimer); svcTimer = null; }
}

function toggleLogs(s) {
  const key = String(s.id);
  if (logsOpen[key]) { logsOpen[key] = false; return; }
  logsOpen[key] = true;
  logSeq[key] = 0;
  serviceLogs[key] = [];
  fetchServiceLogs(s.id, true);
}

async function clearServiceLogs(s) {
  try {
    await api.post(`/api/services/${s.id}/clear-logs`);
    const key = String(s.id);
    serviceLogs[key] = [];
    logSeq[key] = 0;
  } catch (e) { alert(e.message); }
}

function openServiceModal(s = null) {
  editingService.value = s;
  Object.assign(serviceForm, s ? {
    name: s.name, kind: s.kind || 'frontend', dir: s.dir, port: s.port || '',
    start_cmd: s.start_cmd, build_cmd: s.build_cmd || '', install_cmd: s.install_cmd || '',
    auto_build: !!s.auto_build, env: s.env || ''
  } : {
    name: '', kind: 'frontend', dir: '', port: '', start_cmd: '', build_cmd: '', install_cmd: '', auto_build: false, env: ''
  });
  showServiceModal.value = true;
}

async function saveService() {
  if (!detailProject.value) return;
  const body = {
    ...serviceForm,
    port: serviceForm.port === '' || serviceForm.port === null ? null : serviceForm.port
  };
  try {
    if (editingService.value) {
      await api.put(`/api/services/${editingService.value.id}`, body);
    } else {
      await api.post(`/api/projects/${detailProject.value.id}/services`, body);
    }
    showServiceModal.value = false;
    await reloadWorkspace();
    await loadServices(true);
  } catch (e) { alert(e.message); }
}

async function removeService(s) {
  if (!confirm(`删除服务「${s.name}」？正在运行的进程会先被停止。`)) return;
  try {
    await api.del(`/api/services/${s.id}`);
    delete logsOpen[String(s.id)];
    delete serviceLogs[String(s.id)];
    delete logSeq[String(s.id)];
    logEls.delete(Number(s.id));
    await reloadWorkspace();
    await loadServices(true);
  } catch (e) { alert(e.message); }
}

async function servicePost(s, action, label) {
  try {
    await api.post(`/api/services/${s.id}/${action}`);
    await loadServices(true);
    if (logsOpen[String(s.id)]) fetchServiceLogs(s.id, false);
  } catch (e) {
    alert(e.message);
    loadServices(true);
  }
}
function startService(s) { return servicePost(s, 'start', '启动'); }
function stopService(s) { return servicePost(s, 'stop', '停止'); }
function buildService(s) { return servicePost(s, 'build', '编译'); }
function installService(s) { return servicePost(s, 'install', '安装'); }

async function startAllServices() {
  if (!detailProject.value) return;
  try {
    const res = await api.post(`/api/projects/${detailProject.value.id}/services/start-all`);
    const failed = (res.results || []).filter(r => !r.ok);
    if (failed.length) {
      alert('部分服务启动失败：\n' + failed.map(f => `${f.name}：${f.error}`).join('\n'));
    }
    await loadServices(true);
  } catch (e) { alert(e.message); }
}
async function stopAllServices() {
  if (!detailProject.value) return;
  try {
    await api.post(`/api/projects/${detailProject.value.id}/services/stop-all`);
    await loadServices(true);
  } catch (e) { alert(e.message); }
}
function openServiceUrl(s) {
  if (!s.port) return;
  window.open(`http://localhost:${s.port}`, '_blank', 'noopener');
}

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
      { key: 'modules', label: '模块', count: detailProject.value?.module_count ?? null },
      { key: 'todos', label: '待办', count: null },
      { key: 'milestones', label: '里程碑', count: null },
      { key: 'notes', label: '便签', count: null },
      { key: 'links', label: '资料', count: null },
      { key: 'reports', label: '报告', count: null },
      { key: 'services', label: '运行', count: null }
    ];
  }
  return [
    { key: 'timeline', label: '时间线', count: w.logs.length },
    { key: 'modules', label: '模块', count: (w.modules || []).length },
    { key: 'todos', label: '待办', count: w.todos.filter(t => !t.done).length },
    { key: 'milestones', label: '里程碑', count: w.milestones.length },
    { key: 'notes', label: '便签', count: w.notes.length },
    { key: 'links', label: '资料', count: w.links.length },
    { key: 'reports', label: '报告', count: w.reports.length },
    { key: 'services', label: '运行', count: w.services ? w.services.length : 0 }
  ];
});

// ---------- 抽屉：模块视图 ----------
const moduleOptions = computed(() => [
  { value: '', label: '归属模块（可选）' },
  ...((ws.value && ws.value.modules) || []).map(m => ({ value: String(m.id), label: m.name }))
]);

const moduleList = computed(() => {
  const w = ws.value;
  if (!w) return [];
  const map = new Map();
  for (const m of w.modules || []) map.set(m.id, { id: m.id, name: m.name, logs: [], pages: [], latest: '', recentCount: 0 });
  for (const l of w.logs || []) {
    if (!l.module_id || !map.has(l.module_id)) continue;
    const d = map.get(l.module_id);
    d.logs.push(l);
    if (!d.latest) d.latest = l.log_date;
    if (l.log_date >= recentFrom) d.recentCount++;
  }
  for (const d of map.values()) {
    const pc = new Map();
    for (const l of d.logs) {
      for (const p of tagList(l.pages)) pc.set(p, (pc.get(p) || 0) + 1);
    }
    d.pages = [...pc.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([name, count]) => ({ name, count }));
  }
  return [...map.values()];
});

function toggleModule(id) {
  activeModuleId.value = activeModuleId.value === id ? null : id;
}
// 页签条横向溢出时（窗口较窄），滚轮竖向滚动转成横向滚动
function onTabsWheel(e) {
  const el = e.currentTarget;
  if (!el || el.scrollWidth <= el.clientWidth) return;
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    el.scrollLeft += e.deltaY;
    e.preventDefault();
  }
}
function scrollPaneTop() {
  nextTick(() => { if (paneEl.value) paneEl.value.scrollTop = 0; });
}
function openModule(id) {
  if (!id) return;
  drawerTab.value = 'modules';
  activeModuleId.value = id;
  renamingModuleId.value = null;
  scrollPaneTop();
}
function logForModule(m) {
  drawerTab.value = 'timeline';
  formOpen.value = true;
  logForm.module_id = String(m.id);
  scrollPaneTop();
}
async function addModule() {
  const name = newModule.value.trim();
  if (!name) return;
  try {
    const row = await api.post(`/api/projects/${detailProject.value.id}/modules`, { name });
    newModule.value = '';
    await reloadWorkspace();
    activeModuleId.value = row.id;
    scrollPaneTop();
    await loadAll();
  } catch (e) { alert(e.message); }
}
function startRenameModule(m) {
  renamingModuleId.value = m.id;
  renameModuleName.value = m.name;
}
async function saveModuleRename(m) {
  const name = renameModuleName.value.trim();
  if (!name) return alert('模块名称不能为空');
  try {
    await api.put(`/api/modules/${m.id}`, { name });
    renamingModuleId.value = null;
    await reloadWorkspace();
    await loadAll();
  } catch (e) { alert(e.message); }
}
async function removeModule(m) {
  const tip = m.logs.length
    ? `删除模块「${m.name}」？\n其中 ${m.logs.length} 条改动记录会保留，但不再归属模块。`
    : `删除模块「${m.name}」？`;
  if (!confirm(tip)) return;
  try {
    await api.del(`/api/modules/${m.id}`);
    if (activeModuleId.value === m.id) activeModuleId.value = null;
    if (logForm.module_id === String(m.id)) logForm.module_id = '';
    await reloadWorkspace();
    await loadAll();
  } catch (e) { alert(e.message); }
}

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

// 点击热力图格子：查看当日改动记录
const dayLogGroups = computed(() => {
  const logs = dayModal.value?.logs || [];
  const map = new Map();
  for (const l of logs) {
    if (!map.has(l.project_name)) map.set(l.project_name, []);
    map.get(l.project_name).push(l);
  }
  return [...map.entries()].map(([project, items]) => ({ project, project_id: items[0].project_id, items }));
});

async function openDayLogs(c) {
  if (!c || !c.count) return;
  dayModal.value = { date: c.key, count: c.count, logs: [], loading: true, error: '' };
  try {
    const rows = await api.get(`/api/logs?start=${c.key}&end=${c.key}&limit=200`);
    if (dayModal.value && dayModal.value.date === c.key) {
      dayModal.value = { ...dayModal.value, logs: Array.isArray(rows) ? rows : [], loading: false };
    }
  } catch (e) {
    if (dayModal.value) dayModal.value = { ...dayModal.value, loading: false, error: e.message };
  }
}
function openProjectFromDay(g) {
  const p = projects.value.find(x => x.id === g.project_id);
  dayModal.value = null;
  if (p) openDetail(p);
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
  newModule.value = '';
  activeModuleId.value = null;
  renamingModuleId.value = null;
  logForm.module_id = '';
  logForm.pages = '';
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
  try {
    await api.post('/api/logs', {
      project_id: detailProject.value.id,
      log_date: logForm.log_date,
      type: logForm.type,
      title: logForm.title,
      content: logForm.content,
      module_id: logForm.module_id ? Number(logForm.module_id) : null,
      pages: logForm.pages
    });
    logForm.title = '';
    logForm.content = '';
    logForm.pages = '';
    await reloadWorkspace();
    await loadAll();
  } catch (e) { alert(e.message); }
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

watch([drawerTab, () => detailProject.value && detailProject.value.id], ([tab, pid]) => {
  if (tab === 'services' && pid) {
    loadServices(true);
    startSvcPolling();
  } else {
    stopSvcPolling();
  }
});
onBeforeUnmount(stopSvcPolling);

onMounted(loadAll);
</script>
