'use client';
// 统一确认弹窗：useConfirm() 返回 (text, opts?) => Promise<boolean>，
// 与 window.confirm 同构（单文本参数），可机械替换所有原生 confirm 调用点。
// opts.danger=true 时确认按钮为红色（删除/清理类操作）。
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography,
} from '@mui/material';

type ConfirmOpts = { title?: string; danger?: boolean; confirmText?: string; cancelText?: string };
type ConfirmFn = (text: string, opts?: ConfirmOpts) => Promise<boolean>;

const ConfirmCtx = createContext<ConfirmFn>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

type Pending = { text: string; opts?: ConfirmOpts; resolve: (v: boolean) => void };

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const seqRef = useRef(0);

  const confirm = useCallback<ConfirmFn>((text, opts) => {
    return new Promise<boolean>((resolve) => {
      seqRef.current += 1;
      setPending({ text, opts, resolve });
    });
  }, []);

  const settle = (v: boolean) => {
    if (pending) pending.resolve(v);
    setPending(null);
  };

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Dialog
        open={!!pending}
        onClose={() => settle(false)}
        maxWidth="sm"
        fullWidth
        slotProps={{ paper: { style: { width: 560 } } }}
      >
        {pending && (
          <>
            <DialogTitle>{pending.opts?.title ?? '确认操作'}</DialogTitle>
            <DialogContent>
              <Typography variant="body2" style={{ whiteSpace: 'pre-line', lineHeight: 1.7, color: '#333' }}>
                {pending.text}
              </Typography>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => settle(false)}>{pending.opts?.cancelText ?? '取消'}</Button>
              <Button
                variant="contained"
                color={pending.opts?.danger ? 'error' : 'primary'}
                autoFocus
                onClick={() => settle(true)}
              >
                {pending.opts?.confirmText ?? '确认'}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </ConfirmCtx.Provider>
  );
}
