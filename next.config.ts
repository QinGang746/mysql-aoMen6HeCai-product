import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['mysql2'],
  // Next dev 默认只信任启动时的 hostname；手机通过局域网 IP 访问时，
  // 需要把这些 hostname 加入白名单，否则客户端 JS/HMR 会被 dev server 拦截，
  // 表现为“页面能打开，但按钮没反应、输入框 label 不浮动”。
  allowedDevOrigins: ['localhost', '127.0.0.1', '172.20.10.8', '192.168.31.60', '172.20.10.*', '192.168.31.*'],
  // 浏览器控制台日志转发到终端/开发日志会放大 HMR 刷新循环；本地开发关闭，避免页面刷屏
  logging: { browserToTerminal: false },
  // 生产环境打包成独立目录：.next/standalone 自带运行时依赖，服务器无需 npm install
  output: 'standalone',
  // PWA：Service Worker 必须及时更新，不能被浏览器长时间缓存
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' }],
      },
    ];
  },
};

export default nextConfig;
