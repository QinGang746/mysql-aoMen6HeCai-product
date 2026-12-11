import { redirect } from 'next/navigation';

// 业务版「重点关注」（8 Tab）已下线：与系统版双轨维护成本高，收敛为一套，
// 以系统版 /system/insights（阈值 conf_insight_rule_sys）为准。
// 保留旧地址重定向，以免书签失效；SQL 见 lottery_29（菜单已停用，阈值表已清空）。
export default function BusinessInsightsPage() {
  redirect('/system/insights');
}
