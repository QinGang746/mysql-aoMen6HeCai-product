// 设备类型判断：服务端用于会话槽位，客户端用于手机端菜单/布局
export type DeviceType = 'desktop' | 'mobile';

export function isTabletUA(ua: string) {
  return /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
}

export function isMobileUA(ua: string) {
  return isTabletUA(ua) || /iPhone|iPod|Android.*Mobile|Windows Phone|Mobile/i.test(ua);
}

/**
 * 服务端登录时判断设备类型。
 * - Client Hints / 手机 UA 优先；
 * - iPadOS 的桌面 UA 会伪装成 Macintosh，此时用客户端传来的 deviceType 兜底。
 * 该值只用于“一台电脑 + 一台手机”的会话槽位，不作为安全边界。
 */
export function detectDeviceType(
  headers: { ua?: string | null; mobileHint?: string | null },
  clientHint?: unknown,
): DeviceType {
  const ua = headers.ua ?? '';
  if (headers.mobileHint === '?1') return 'mobile';
  if (isMobileUA(ua)) return 'mobile';

  const ambiguousApple = /Macintosh/i.test(ua) && !/Mobile/i.test(ua);
  if (ambiguousApple && (clientHint === 'mobile' || clientHint === 'desktop')) {
    return clientHint;
  }
  return 'desktop';
}

/** 客户端登录时上报实际设备类型（主要解决 iPad 桌面 UA） */
export function clientDeviceType(): DeviceType {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent;
  const tablet = /iPad|Tablet/i.test(ua)
    || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
    || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const phone = /iPhone|iPod|Android.*Mobile|Windows Phone|Mobile/i.test(ua);
  return tablet || phone ? 'mobile' : 'desktop';
}
