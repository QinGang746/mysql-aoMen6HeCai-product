import type { MetadataRoute } from 'next';

// PWA 清单：可安装到 Android/iOS 主屏幕；Capacitor 原生壳仍复用同一套页面。
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: '数据看板',
    short_name: '数据看板',
    description: '开奖数据、平台预测与自动采集管理看板',
    lang: 'zh-CN',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f4f6f9',
    theme_color: '#4f7fc0',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: '首页看板', short_name: '首页', url: '/', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: '开奖历史', short_name: '开奖', url: '/draws', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: '重点关注', short_name: '关注', url: '/system/insights', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: '预测数据', short_name: '预测', url: '/admin/predictions', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
