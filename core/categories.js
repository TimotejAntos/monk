// The category list. Shared by the tracker (main process) and the UI.
// `focus` says how time here counts:
//   focused    = deep work
//   neutral    = work, but not deep (messages, admin, misc)
//   break      = a break you chose: part of the work day, never a distraction
//   distracted = distraction
export const CATEGORIES = {
  code:          { label: 'Code',           color: '#7C9BFF', focus: 'focused' },
  ai:            { label: 'AI & research',  color: '#B49CFF', focus: 'focused' },
  design:        { label: 'Design & video', color: '#FF9C7A', focus: 'focused' },
  communication: { label: 'Messages',       color: '#5ED1C1', focus: 'neutral' },
  meetings:      { label: 'Meetings',       color: '#F2C75C', focus: 'focused' },
  admin:         { label: 'Admin & docs',   color: '#9CD48A', focus: 'neutral' },
  entertainment: { label: 'Distraction',    color: '#F4524D', focus: 'distracted' },
  miscellaneous: { label: 'Misc',           color: '#8E8E9A', focus: 'neutral' },
  // Not from rules: these come from sessions you start or log yourself.
  // Focus time with no app in front (reading, thinking, paper) or a "not a distraction" you allowed.
  // Drawn as a hatched block with a blue edge; this color is its swatch and ribbon segment.
  focus:         { label: 'Focus',          color: '#A8BBFF', focus: 'focused' },
  break:         { label: 'Break',          color: '#FF8FC7', focus: 'break' },
};

// What the AI categorizer may answer (the session-only ones are left out).
export const CATEGORY_ORDER = ['code', 'ai', 'design', 'communication', 'meetings', 'admin', 'entertainment', 'miscellaneous'];

// What you can pick when you log a block yourself.
export const LOG_CATEGORIES = ['code', 'ai', 'design', 'meetings', 'communication', 'admin', 'miscellaneous'];

export function categoryOf(key) {
  return CATEGORIES[key] || CATEGORIES.miscellaneous;
}
