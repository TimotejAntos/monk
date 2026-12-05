// Prints the SHAPE of the window in front (field names only, title hidden).
// For checking that the native get-windows add-on works on this PC.
import { activeWindow } from 'get-windows';

const w = await activeWindow();
console.log(
  w
    ? { keys: Object.keys(w), owner: { name: w.owner?.name, hasPath: !!w.owner?.path }, hasTitle: !!w.title, hasUrl: 'url' in w, idType: typeof w.id }
    : 'no window',
);
