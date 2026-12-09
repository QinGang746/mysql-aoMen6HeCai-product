import { redirect } from 'next/navigation';

// 预测决策已并入「重点关注·系统版」（按 开奖侧/预测侧/信号侧/工具侧 分类）。
// 保留旧地址重定向，以免书签失效。
export default function DecisionPage() {
  redirect('/system/insights');
}