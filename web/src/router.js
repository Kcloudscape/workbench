import { createRouter, createWebHistory } from 'vue-router';
import Dashboard from './views/Dashboard.vue';
import Reports from './views/Reports.vue';
import Todos from './views/Todos.vue';
import Inbox from './views/Inbox.vue';
import Insights from './views/Insights.vue';
import Notes from './views/Notes.vue';
import AIRadar from './views/AIRadar.vue';
import Library from './views/Library.vue';

const routes = [
  { path: '/', name: 'dashboard', component: Dashboard, meta: { title: '项目空间' } },
  { path: '/todos', name: 'todos', component: Todos, meta: { title: '待办任务' } },
  { path: '/inbox', name: 'inbox', component: Inbox, meta: { title: '收集箱' } },
  { path: '/library', name: 'library', component: Library, meta: { title: '资料库' } },
  { path: '/reports', name: 'reports', component: Reports, meta: { title: '报告中心' } },
  { path: '/insights', name: 'insights', component: Insights, meta: { title: '数据洞察' } },
  { path: '/notes', name: 'notes', component: Notes, meta: { title: '备忘便签' } },
  { path: '/ai-radar', name: 'ai-radar', component: AIRadar, meta: { title: 'AI 活动雷达' } }
];

const router = createRouter({
  history: createWebHistory(),
  routes
});

router.afterEach(to => {
  document.title = `${to.meta.title} · 个人工作台`;
});

export default router;
