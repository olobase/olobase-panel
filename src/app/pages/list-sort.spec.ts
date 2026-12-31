import { columnsOf, nextSort, sortOf } from './list-sort';

describe('sorting of the lists', () => {
  it('sorts by the columns a list has', () => {
    expect(columnsOf('item').map((c) => c.by)).toEqual(['label', 'description']);
    expect(columnsOf('property').map((c) => c.by)).toEqual(['label', 'key', 'datatype', 'description']);
    expect(columnsOf('schema').map((c) => c.by)).toEqual(['label', 'key', 'description']);
  });

  it('reads the address and ignores what does not fit', () => {
    expect(sortOf('property', 'key', 'desc')).toEqual({ by: 'key', order: 'desc' });
    expect(sortOf('item', 'label', undefined)).toEqual({ by: 'label', order: 'asc' });
    expect(sortOf('item', 'key', 'asc')).toBeNull();
    expect(sortOf('item', undefined, 'desc')).toBeNull();
  });

  it('goes ascending, descending, back to ID order', () => {
    const up = nextSort(null, 'label');
    const down = nextSort(up, 'label');
    expect([up?.order, down?.order]).toEqual(['asc', 'desc']);
    expect(nextSort(down, 'label')).toBeNull();
    expect(nextSort(down, 'key')).toEqual({ by: 'key', order: 'asc' });
  });
});
