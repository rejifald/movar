/**
 * Asset imports a bundler resolves. A bare `.svg` import is the file's URL; `?raw` is its text.
 *
 * Declared here, and referenced by path from the files that import one, because projects that
 * compile this package's source through the `@movar/ui` alias (`@movar/app-shell`,
 * `@movar/options-ui`) load no bundler client types of their own.
 */
declare module '*.svg' {
  const url: string;
  export default url;
}

declare module '*.svg?raw' {
  const source: string;
  export default source;
}
