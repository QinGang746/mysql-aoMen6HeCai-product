import { redirect } from 'next/navigation';

// 历史记录已合并进「开奖历史」，保留旧地址以免书签失效
export default function History() {
  redirect('/draws');
}
