'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Typography, IconButton, Drawer, List, ListItemButton, ListItemText,
  ListSubheader, Collapse, Box,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import DashboardOutlined from '@mui/icons-material/DashboardOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import InsightsOutlined from '@mui/icons-material/InsightsOutlined';
import BuildOutlined from '@mui/icons-material/BuildOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import SecurityOutlined from '@mui/icons-material/SecurityOutlined';
import { useAuth } from './AuthProvider';
import ProfileDialog from './ProfileDialog';

export const SIDEBAR_W = 220;

type Item = { href?: string; label: string; soon?: boolean };
type Group = { code?: string; title: string; items: Item[] };

// 左下角展示的 8 字激励词（不展示账号角色）
const SLOGAN = '鸿运当头 财源广进';

// 纯前端随机头像：按用户名做稳定哈希，生成渐变球 + 首字
const AVATAR_COLORS: [string, string][] = [
  ['#4f7fc0', '#8db8ef'],
  ['#b06ab3', '#e0a0d8'],
  ['#e08a45', '#f4bf8a'],
  ['#2e9e5b', '#84d6a4'],
  ['#8e6cc7', '#c4abe8'],
  ['#d45d79', '#f0a6b8'],
];
function avatarOf(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const [c1, c2] = AVATAR_COLORS[h % AVATAR_COLORS.length];
  return { c1, c2, initial: (name || '?').slice(0, 1).toUpperCase() };
}

// 一级菜单图标（按菜单编码映射，未知编码用默认箭头）
const GROUP_ICONS: Record<string, React.ElementType> = {
  'group.overview': DashboardOutlined,
  'group.history': HistoryOutlined,
  'group.platform': InsightsOutlined,
  'group.admin': BuildOutlined,
  'group.config': SettingsOutlined,
  'group.system': SecurityOutlined,
};
const groupIcon = (code?: string) => GROUP_ICONS[code ?? ''] ?? ChevronRight;

// 与看板其余部分一致的中性色 + 蓝色强调
const C = { text: '#3b4656', muted: '#8a94a3', line: '#e5e9ef', primary: '#4f7fc0', soft: '#e9f0fa', softHover: '#dfe9f7' };

const itemSx = {
  mx: 1.25, my: '1px', px: 1.5, pl: 6, py: 0.25, minHeight: 33, borderRadius: '8px', color: C.text,
  '&:hover': { bgcolor: '#f3f6fa' },
  '&.Mui-selected': {
    bgcolor: C.soft, color: '#3f6fb0', position: 'relative',
    '&:hover': { bgcolor: C.softHover },
    '&::before': { content: '""', position: 'absolute', left: -10, top: 9, bottom: 9, width: 3, borderRadius: '0 3px 3px 0', bgcolor: C.primary },
  },
  '&.Mui-disabled': { opacity: 1, color: '#a9b1bd' },
} as const;

function Menu({ onPick, onProfile }: { onPick?: () => void; onProfile?: () => void }) {
  const path = usePathname();
  // 配置管理、系统管理默认折叠；用户展开后在当前页面生命周期内保持
  const [closed, setClosed] = useState<Record<string, boolean>>({ 'group.config': true, 'group.system': true });
  const { user, menus, logout } = useAuth();
  const groups: Group[] = menus.map((g) => ({
    code: g.code,
    title: g.title,
    items: g.children.map((c) => ({ href: c.path, label: c.title })),
  }));
  const displayName = user?.username || '游客';
  const avatar = avatarOf(displayName);
  return (
    <Box sx={{ width: '100%', height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }} role="navigation">
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2.5, height: 52, flexShrink: 0 }}>
        <Box sx={{ width: 8, height: 22, borderRadius: 1, bgcolor: C.primary }} />
        <Typography sx={{ fontWeight: 700, fontSize: 17, letterSpacing: 1, color: '#2f3a4a' }}>数据看板</Typography>
      </Box>
      <List dense disablePadding sx={menuScrollSx}>
        {groups.map((g) => {
          const key = g.code ?? g.title;
          const open = !closed[key];
          const GroupIcon = groupIcon(g.code);
          return (
            <Box key={key} sx={{ mb: 0.25 }}>
              <ListSubheader
                disableSticky
                onClick={() => setClosed({ ...closed, [key]: open })}
                sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', lineHeight: '30px', px: 2.5, mt: 0.5, cursor: 'pointer', fontSize: 13.5, fontWeight: 700, color: '#2f3a4a', bgcolor: 'transparent', '&:hover': { color: C.primary } }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                  <GroupIcon sx={{ fontSize: 18, color: C.muted, flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.title}</span>
                </Box>
                <ExpandMore sx={{ fontSize: 18, flexShrink: 0, transition: 'transform .2s', transform: open ? 'none' : 'rotate(-90deg)' }} />
              </ListSubheader>
              <Collapse in={open} unmountOnExit>
                {g.items.map((i) => i.href ? (
                  <ListItemButton key={i.label} component={Link} href={i.href} selected={path === i.href} onClick={onPick} sx={itemSx}>
                    <ListItemText primary={i.label} slotProps={{ primary: { sx: { fontSize: 12, fontWeight: 'inherit', letterSpacing: 0.3 } } }} />
                  </ListItemButton>
                ) : (
                  <ListItemButton key={i.label} disabled sx={itemSx}>
                    <ListItemText primary={i.label} slotProps={{ primary: { sx: { fontSize: 12, letterSpacing: 0.3 } } }} />
                    {i.soon && <Box component="span" sx={{ fontSize: 11, px: 0.75, py: '1px', borderRadius: '6px', bgcolor: '#eef1f5', color: C.muted, whiteSpace: 'nowrap' }}>即将</Box>}
                  </ListItemButton>
                ))}
              </Collapse>
            </Box>
          );
        })}
      </List>
      <Box sx={{ px: 2, pt: 1.25, pb: 'calc(18px + env(safe-area-inset-bottom))', mt: 1, borderTop: `1px solid ${C.line}`, flexShrink: 0, bgcolor: '#fff' }}>
        {/* 上部分 2/3：随机头像 + 名字 + 退出 */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 36 }}>
          <Box
            onClick={onProfile}
            role="button"
            tabIndex={0}
            title="查看个人信息"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onProfile?.(); }
            }}
            sx={{
              display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0,
              cursor: 'pointer', borderRadius: '8px', px: 0.5, py: 0.25, mx: -0.5,
              '&:hover': { bgcolor: '#f3f6fa' },
              '&:focus-visible': { outline: '2px solid #4f7fc0', outlineOffset: 1 },
            }}
          >
            <Box
              aria-hidden
              sx={{
                width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#fff', fontSize: 13, fontWeight: 700, letterSpacing: 0,
                background: `radial-gradient(circle at 30% 24%, rgba(255,255,255,.55), rgba(255,255,255,0) 42%), linear-gradient(135deg, ${avatar.c1}, ${avatar.c2})`,
                boxShadow: '0 1px 3px rgba(47,58,74,.18)',
              }}
            >
              {avatar.initial}
            </Box>
            <Typography sx={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: '#2f3a4a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {displayName}
            </Typography>
          </Box>
          <button
            onClick={() => void logout()}
            className="nav-logout"
            title="退出登录后可以切换其它账号"
          >退出登录</button>
        </Box>
        {/* 下部分 1/3：8 字激励词 */}
        <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 18, mt: 0.25 }}>
          <Typography sx={{ fontSize: 11, fontWeight: 600, color: '#c9822b', letterSpacing: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {SLOGAN}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

// 侧栏容器：固定高度，内容区独立滚动，登录信息固定在底部
const paperSx = {
  width: SIDEBAR_W, height: '100dvh', maxHeight: '100dvh', boxSizing: 'border-box', overflow: 'hidden',
  display: 'flex', flexDirection: 'column',
  bgcolor: '#fff', borderRight: `1px solid ${C.line}`,
} as const;

const menuScrollSx = {
  flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden',
  scrollbarWidth: 'thin', scrollbarColor: '#d3d9e2 transparent',
  '&::-webkit-scrollbar': { width: 6 },
  '&::-webkit-scrollbar-thumb': { background: '#d3d9e2', borderRadius: 3 },
} as const;

const RAIL_W = 44; // 折叠后只留一条窄边栏，放展开开关

export default function Sidebar() {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  // 记住折叠状态（挂载后再读，避免服务端渲染不一致）
  useEffect(() => {
    try { setCollapsed(localStorage.getItem('sidebar-collapsed') === '1'); } catch { /* ignore */ }
  }, []);
  const toggle = () => setCollapsed((c) => {
    const n = !c;
    try { localStorage.setItem('sidebar-collapsed', n ? '1' : '0'); } catch { /* ignore */ }
    return n;
  });
  const w = collapsed ? RAIL_W : SIDEBAR_W;
  return (
    <>
      {/* 窄屏：简易顶部栏 + 抽屉（不使用 MUI AppBar 的主色与阴影） */}
      <div
        className="mobile-topbar"
        style={{
          alignItems: 'center', gap: 4, padding: '4px 8px',
          background: '#fff', borderBottom: `1px solid ${C.line}`,
          position: 'sticky', top: 0, zIndex: 1100,
        }}
      >
        <IconButton size="small" onClick={() => setOpen(true)} aria-label="菜单">
          <MenuIcon fontSize="small" />
        </IconButton>
        <span style={{ fontSize: 15, fontWeight: 600, color: '#2f3a4a' }}>数据看板</span>
      </div>
      <Drawer variant="temporary" open={open} onClose={() => setOpen(false)} sx={{ display: { md: 'none' }, '& .MuiDrawer-paper': paperSx }} ModalProps={{ keepMounted: true }}>
        <Menu onPick={() => setOpen(false)} onProfile={() => { setOpen(false); setProfileOpen(true); }} />
      </Drawer>
      {/* 宽屏：固定侧栏，可折叠成窄边栏 */}
      <Drawer
        variant="permanent"
        open
        sx={{
          display: { xs: 'none', md: 'block' }, width: w, flexShrink: 0, transition: 'width .2s ease',
          '& .MuiDrawer-paper': { ...paperSx, width: w, transition: 'width .2s ease' },
        }}
      >
        {!collapsed && <Menu onProfile={() => setProfileOpen(true)} />}
      </Drawer>
      <IconButton
        onClick={toggle}
        aria-label={collapsed ? '展开菜单' : '折叠菜单'}
        title={collapsed ? '展开菜单' : '折叠菜单'}
        size="small"
        sx={{
          display: { xs: 'none', md: 'inline-flex' }, position: 'fixed', top: 14, zIndex: 1300,
          left: collapsed ? (RAIL_W - 26) / 2 : SIDEBAR_W - 15, width: 26, height: 26,
          bgcolor: '#fff', color: '#6b7788', border: '1px solid #e5e9ef', boxShadow: '0 1px 3px rgba(47,58,74,.1)',
          transition: 'left .2s ease', '&:hover': { bgcolor: '#f3f6fa', color: '#4f7fc0' },
        }}
      >
        {collapsed ? <ChevronRight sx={{ fontSize: 18 }} /> : <ChevronLeft sx={{ fontSize: 18 }} />}
      </IconButton>
      <ProfileDialog open={profileOpen} onClose={() => setProfileOpen(false)} />
    </>
  );
}
