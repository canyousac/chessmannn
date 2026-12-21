export function shouldSkipStartupBrandIntro(pathname: string): boolean {
  return /^\/(?:t|event)\//.test(pathname) || /^\/status\/[^/]+\/?$/.test(pathname);
}
