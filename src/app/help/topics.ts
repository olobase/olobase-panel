/** Short explanations shown next to a term of the forms (see `Help`). */
export interface Topic {
  title: string;
  /** One or two sentences, in plain words. */
  text: string;
  example?: string;
  /** Page and heading in the user guide. */
  guide: string;
}

const DOCS = 'https://github.com/olobase/olobase-docs/blob/main/docs-';

/** Address of a section of the documentation, such as `guide/concepts/schemas#subtypes`. */
export function docsUrl(path: string): string {
  const [page, heading] = path.split('#');
  return `${DOCS}${page.includes('/') ? page : page + '/index'}.md${heading ? '#' + heading : ''}`;
}

export function guideUrl(t: Topic): string {
  return docsUrl(`guide/${t.guide}`);
}

export const TOPICS = {
  // Every form
  terms: {
    title: 'Labels and descriptions',
    text: 'The label is the name people see. The description tells things with the same name apart. Under “Also known as” go other names that the search should find.',
    example: 'Paris, “capital of France”, also known as “City of Light”.',
    guide: 'concepts/data-model#terms',
  },
  statements: {
    title: 'Statements',
    text: 'Each statement is one fact: a property and a value. Choose “unknown value” if there is one but nobody knows it, and “no value” if there is none.',
    example: 'date of birth: 1815; children: no value.',
    guide: 'concepts/statements#unknown-value-and-no-value',
  },
  rank: {
    title: 'Rank',
    text: 'Matters when a property has several values. “preferred” marks the best or current one. “deprecated” keeps a value that is known to be wrong: queries leave it out.',
    example: 'Of three population figures, the latest is preferred.',
    guide: 'concepts/statements#ranks',
  },
  qualifier: {
    title: 'Qualifiers',
    text: 'Details about this one value, such as when it was true or in which role.',
    example: 'spouse: William King, with the qualifier start time: 1835.',
    guide: 'concepts/statements#qualifiers',
  },
  reference: {
    title: 'Reference',
    text: 'Where this value comes from. Lines in one reference describe the same source; add another reference for a second source.',
    example: 'stated in: a book, page: 42. Or just a web address.',
    guide: 'concepts/statements#references',
  },

  // Properties
  datatype: {
    title: 'Datatype',
    text: 'What kind of value the property takes. Choose with care: it cannot be changed later.',
    example: 'time for a birthday, item for a link to another entry, external_id for a number in another database.',
    guide: 'concepts/values',
  },
  key: {
    title: 'Key',
    text: 'A name for programs and queries, the same in every language. It is made from the English label if you leave it empty.',
    example: '“date of birth” becomes date_of_birth.',
    guide: 'concepts/data-model#property-keys',
  },
  formatter: {
    title: 'Formatter URL',
    text: 'Turns the ID into a link. $1 stands for the ID.',
    example: 'https://www.wikidata.org/wiki/$1',
    guide: 'concepts/values#external_id',
  },
  iri: {
    title: 'Equivalent IRI',
    text: 'The address of the same thing in the other database’s own data, so that queries can connect the two. Leave it empty if you do not know one.',
    example: 'http://www.wikidata.org/entity/$1',
    guide: 'wikidata',
  },

  // Schemas
  applies: {
    title: 'Applies to',
    text: 'The schema is for all items of these types. A type is an ordinary item, and items name it with the property shown here.',
    example: 'Book Fair is an “instance of” event, so the schema for event applies to it.',
    guide: 'concepts/schemas-by-example#item-type-schema',
  },
  subtypes: {
    title: 'Include subtypes',
    text: 'The schema then also covers more special types. A type becomes a subtype with a “subclass of” statement.',
    example: 'If concert is a “subclass of” event, concerts get the fields of event too.',
    guide: 'concepts/schemas-by-example#step-2-a-concert-is-an-event',
  },
  languages: {
    title: 'Labels expected in',
    text: 'The languages in which each item should have a name. A missing one is a warning; saving is still possible.',
    guide: 'concepts/schemas#a-schema',
  },
  fields: {
    title: 'Fields',
    text: 'The properties an item of this type should have, in the order of the form. They are a help, not a lock: other properties are still allowed, and a missing value is only a warning.',
    guide: 'concepts/schemas-by-example#step-4-something-is-missing',
  },
  required: {
    title: 'Required',
    text: 'Every item should have a value here. Without one there is a warning; the item is saved anyway.',
    example: 'The start date of an event.',
    guide: 'concepts/schemas#a-schema',
  },
  several: {
    title: 'Several values',
    text: 'On: any number of values is fine. Off: more than one is a warning.',
    example: 'On for occupation, off for date of birth.',
    guide: 'concepts/schemas#a-schema',
  },
  source: {
    title: 'Source expected',
    text: 'Each value should say where it comes from, with at least one reference. Without one there is a warning.',
    example: 'A date of birth with the web address of the register.',
    guide: 'concepts/statements#references',
  },
  target: {
    title: 'Linked items should be',
    text: 'For properties that link to another item: which types fit. The form then suggests only those. Leave it empty to allow any item.',
    example: 'The location of an event should be a venue.',
    guide: 'concepts/schemas#a-schema',
  },
  fieldQualifiers: {
    title: 'Expected qualifiers',
    text: 'Details that each value of this field should carry. The form opens a line for each.',
    example: 'spouse with a start time.',
    guide: 'concepts/statements#qualifiers',
  },
  report: {
    title: 'All items',
    text: 'Goes through every item this schema applies to and lists what is missing. It changes nothing.',
    example: 'An ID that two items share often means that one thing was entered twice.',
    guide: 'concepts/schemas-by-example#step-5-check-all-items',
  },
} satisfies Record<string, Topic>;

export type TopicId = keyof typeof TOPICS;
