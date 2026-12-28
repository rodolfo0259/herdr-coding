// Pure helpers for new-menu-dev. No herdr imports: `node --test` runs them as they are.

/* shared:begin account-launch */
/** `argv` na conta escolhida no rodapé (mod accounts, shared("accounts.selected")): o prefixo `launch`
 *  dela vai na frente. Sem escolha, na conta principal ou em outra máquina, o argv não muda. */
export function withAccount(argv, selected, machine) {
  const launch = machine ? null : selected?.[argv?.[0]]?.launch;
  return Array.isArray(launch) ? [...launch, ...argv] : argv;
}
/* shared:end */
