import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Xcode compiles a storyboard's `WKWebView` with the private views its own WebKit
 * puts inside. An older macOS has no such classes, cannot decode the view, and
 * opens an empty window. Only a run on that macOS shows it, so keep web views in code.
 */
describe('Safari host app storyboards', () => {
  it.each(['macOS (App)', 'iOS (App)'])('%s holds no web view', (target) => {
    const storyboard = readFileSync(
      path.resolve(__dirname, '../../safari/Movar', target, 'Base.lproj/Main.storyboard'),
      'utf8',
    );

    expect(storyboard).toContain('customClass="ViewController"');
    expect(storyboard).not.toMatch(/<wkWebView|property="webView"/);
  });
});
