import { SortColumn } from '../core/api';
import { EntityKind } from '../core/models';

export interface ListSort {
  by: SortColumn;
  order: 'asc' | 'desc';
}

/** The columns of a list, all of them sortable. */
export function columnsOf(kind: EntityKind): { by: SortColumn; title: string }[] {
  return [
    { by: 'label' as const, title: 'Label' },
    ...(kind !== 'item' ? [{ by: 'key' as const, title: 'Key' }] : []),
    ...(kind === 'property' ? [{ by: 'datatype' as const, title: 'Datatype' }] : []),
    { by: 'description' as const, title: 'Description' },
  ];
}

/** Reads the `sort` and `order` query parameters; `null`: in ID order. */
export function sortOf(kind: EntityKind, sort: string | undefined, order: string | undefined): ListSort | null {
  const column = columnsOf(kind).find((c) => c.by === sort);
  return column ? { by: column.by, order: order === 'desc' ? 'desc' : 'asc' } : null;
}

/** The order after a click on a column: ascending, descending, ID order. */
export function nextSort(current: ListSort | null, by: SortColumn): ListSort | null {
  if (current?.by !== by) return { by, order: 'asc' };
  return current.order === 'asc' ? { by, order: 'desc' } : null;
}
