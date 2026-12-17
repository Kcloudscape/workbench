import { createRouter, createWebHistory } from 'vue-router';
import Dashboard from './views/Dashboard.vue';
import Reports from './views/Reports.vue';
import Notes from './views/Notes.vue';
import AIRadar from './views/AIRadar.vue';

const routes = [
  { path: '/', name: 'dashboard', component: Dashboard, meta: { title: '项目空间' } },
  { path: '/reports', name: 'reports', component: Reports, meta: { title: '报告中心' } },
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
