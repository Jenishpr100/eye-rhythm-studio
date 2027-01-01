/** The https address of this page, when the local server offers one and it is needed. */
export function secureAddress(): string | null {
  const port = document.querySelector<HTMLMetaElement>('meta[name="suite-https-port"]')?.content;
  if (window.isSecureContext || !port) return null;
  return `https://${window.location.hostname}:${port}/${window.location.hash}`;
}
