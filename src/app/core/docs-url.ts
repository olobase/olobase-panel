const DOCS = 'https://docs.olobase.org/';

/** Address of a section of the documentation, such as `guide/concepts/schemas#subtypes`. */
export function docsUrl(path: string): string {
  return DOCS + path;
}
