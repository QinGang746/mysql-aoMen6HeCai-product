'use client';
import PredictionPane from '@/components/PredictionPane';

// 开发中ing（原预测查看）：左侧保留日期与平台勾选，右侧留空待二次开发
export default function Page() {
  return <PredictionPane api="/api/platform/view" showRight={false} />;
}
