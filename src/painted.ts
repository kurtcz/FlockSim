// Resolves when the browser has drawn what the page is now; at once in a tab
// out of sight, which draws nothing. Firefox draws no frame of the page while it
// compiles shaders, so what is to be seen meanwhile must be drawn before.
export function painted(): Promise<void> {
  if (document.hidden) return Promise.resolve();
  return new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
    window.setTimeout(done, 1000);
  });
}
