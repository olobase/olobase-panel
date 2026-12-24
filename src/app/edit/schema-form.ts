import { Entity, SchemaField, Statement } from '../core/models';

/** A schema as the editor needs it: properties named by key. */
export interface FormSchema {
  id: string;
  label: string;
  /** `{ instance_of: ["E5"] }`: the type property and the types it applies to. */
  appliesTo: Record<string, string[]>;
  fields: SchemaField[];
}

/** What the applicable schemas expect of one property. */
export interface Expectation {
  required: boolean;
  /** `false` when some schema allows only one value. */
  multiple: boolean;
  /** Labels of the schemas that ask for it. */
  schemas: string[];
}

export function toFormSchema(e: Entity, label: string): FormSchema {
  return { id: e.id, label, appliesTo: e.applies_to ?? {}, fields: e.fields ?? [] };
}

/** The item IDs among the values of a property. */
function itemValues(list: Statement[] | undefined): string[] {
  return (list ?? []).flatMap((s) => (s.value.type === 'item' ? [s.value.value] : []));
}

/** Schemas whose `applies_to` matches the item's type statements. */
export function applicable(schemas: FormSchema[], statements: Record<string, Statement[]>): FormSchema[] {
  return schemas.filter((s) =>
    Object.entries(s.appliesTo).some(([typeProperty, types]) =>
      itemValues(statements[typeProperty]).some((v) => types.includes(v)),
    ),
  );
}

/** Expected properties in form order (schema by schema, field by field), merged. */
export function expectations(schemas: FormSchema[]): Map<string, Expectation> {
  const out = new Map<string, Expectation>();
  for (const s of schemas) {
    for (const f of s.fields) {
      const e = out.get(f.property) ?? { required: false, multiple: true, schemas: [] };
      e.required ||= !!f.required;
      e.multiple &&= f.multiple !== false;
      if (!e.schemas.includes(s.label)) e.schemas.push(s.label);
      out.set(f.property, e);
    }
  }
  return out;
}

/** The type property of the schemas (the key in `applies_to`), if they agree. */
export function typeProperty(schemas: FormSchema[]): string | undefined {
  return schemas.flatMap((s) => Object.keys(s.appliesTo))[0];
}

/** The types a property's item values should have (union of the schemas' `target`s). */
export function targetTypes(schemas: FormSchema[], property: string): string[] {
  const out = new Set<string>();
  for (const s of schemas)
    for (const f of s.fields)
      if (f.property === property) for (const ids of Object.values(f.target ?? {})) ids.forEach((id) => out.add(id));
  return [...out];
}

/** The expected qualifiers of a property's statements, first schema first. */
export function qualifierFields(schemas: FormSchema[], property: string): SchemaField[] {
  const out: SchemaField[] = [];
  for (const s of schemas)
    for (const f of s.fields)
      if (f.property === property)
        for (const q of f.qualifiers ?? []) if (!out.some((o) => o.property === q.property)) out.push(q);
  return out;
}
