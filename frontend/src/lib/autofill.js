// Spread onto any input that is not a login field ({...noAutofill}) so browsers
// and password managers (1Password, LastPass, Bitwarden, Dashlane) leave it alone.
// Real credential fields keep proper autocomplete values instead (username,
// current-password, new-password) so saving and filling logins still works.
export const noAutofill = {
  autoComplete: 'off',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
}
