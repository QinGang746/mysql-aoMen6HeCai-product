'use client';
// 全局错误边界：渲染异常时显示可操作提示，可「重试」恢复；可展开错误摘要辅助定位。
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [detail, setDetail] = useState(false);
  useEffect(() => {
    // 仅控制台留痕，便于本地排查；不上报远端
    console.error('[页面错误]', error?.message ?? error);
  }, [error]);
  return (
    <Box style={{ padding: '60px 16px', textAlign: 'center' }}>
      <Typography variant="h5" style={{ marginBottom: 8 }}>页面出错了</Typography>
      <Typography variant="body2" style={{ color: '#888', marginBottom: 20 }}>
        渲染过程中发生异常。可点击「重试」重新加载本页；持续失败请刷新浏览器或联系管理员。
      </Typography>
      <Button variant="contained" startIcon={<RefreshOutlined />} onClick={() => reset()} style={{ marginRight: 10 }}>重试</Button>
      <Button onClick={() => setDetail((v) => !v)} style={{ textTransform: 'none' }}>{detail ? '收起详情' : '查看详情'}</Button>
      {detail && (
        <Alert severity="error" style={{ marginTop: 16, textAlign: 'left', maxWidth: 720, margin: '16px auto' }}>
          {error?.message ?? String(error)}{error?.digest ? `  (digest: ${error.digest})` : ''}
        </Alert>
      )}
    </Box>
  );
}
