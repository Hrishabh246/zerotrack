/**
 * Global currency symbol. Set once by the settings provider when settings load;
 * every money() call in the app picks it up automatically — so a user's choice
 * of EUR/USD/etc. shows up everywhere (cards, tables, modals) without threading
 * props through the whole tree.
 */
let symbol = '$';

export function setCurrencySymbol(s: string | null | undefined) {
  symbol = (s && s.trim()) || '$';
}

export function getCurrencySymbol() {
  return symbol;
}
