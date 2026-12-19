import {createContext} from 'react';

// Keep saved Markdown and custom renderers free of presentation-only nodes.
export const LiveInk = createContext(false);
