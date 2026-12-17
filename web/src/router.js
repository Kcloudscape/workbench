import { createRouter, createWebHistory } from 'vue-router';
import Dashboard from './views/Dashboard.vue';
import Reports from './views/Reports.vue';
import ComingSoon from './views/ComingSoon.vue';

const routes = [
  { path: '/', name: 'dashboard', component: Dashboard, meta: { title: '项目驾驶舱' } },
  { path: '/reports', name: 'reports', component: Reports, meta: { title: '报告中心' } },
  { path: '/notes', name: 'notes', component: ComingSoon, meta: { title: '备忘与分析', desc: '便签墙 + 项目投入统计 + 报告产出趋势，分析类内容可由开发 agent 产出后在此展示（M5）' } },
  { path: '/ai-radar', name: 'ai-radar', component: ComingSoon, meta: { title: 'AI 活动雷达', desc: '各 AI 平台免费积分/活动聚合 + 手动签到打卡记录（M5）' } }
];

const router = createRouter({
  history: createWebHistory(),
  routes
});

router.afterEach(to => {
  document.title = `${to.meta.title} · 个人工作台`;
});

export default router;
