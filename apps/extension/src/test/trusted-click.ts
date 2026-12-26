/**
 * A click the page under test sees as the user's own.
 *
 * jsdom marks everything `click()` and `dispatchEvent()` send as untrusted and
 * pins `isTrusted` on the event, so this enters one level lower, at the internal
 * dispatch a browser's own input would use. Bubbling and retargeting stay real.
 */
export function trustedClick(target: Element): void {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
  const eventImpl = implOf(event) as { isTrusted: boolean };
  eventImpl.isTrusted = true;
  (implOf(target) as { _dispatch: (event: unknown) => void })._dispatch(eventImpl);
}

/** jsdom keeps the object behind each DOM wrapper under an `impl` symbol. */
function implOf(wrapper: object): unknown {
  const key = Object.getOwnPropertySymbols(wrapper).find((symbol) => symbol.description === 'impl');
  if (key === undefined) throw new Error('trustedClick needs the jsdom environment');
  return Reflect.get(wrapper, key);
}
