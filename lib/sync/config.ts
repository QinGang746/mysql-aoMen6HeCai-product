// 数据同步的上游配置。地址变化时只改这里。
// hosts 按顺序做健康检查；当前页面实际使用的是第一个。
export const SYNC_CONFIG: { game: string; recentCount: number; hosts: { name: string; url: string }[] } = {
  game: 'am',                 // 当前只同步新澳门六合彩
  recentCount: 50,            // “拉取近期数据”的期数
  hosts: [
    { name: '页面实际使用', url: 'https://ls.48kjj.com:1888' },
    { name: '旧地址（fetch_data.py / fetch 路由）', url: 'https://kj.9bkj.com:1888' },
  ],
};
