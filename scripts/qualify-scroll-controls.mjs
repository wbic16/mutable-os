// Use the same visible disclosure and inspector controls as an author.
export async function scrollPanel(shell, name, open = true) {
  const button = name => shell.getByRole('button', {name, exact: true});
  if (!open) {
    if (await button('Close inspector').isVisible()) await button('Close inspector').click();
    return;
  }
  if (!await button('Close inspector').isVisible()) await button('Inspector').click();
  await button(name).click();
}
export async function scrollSave(shell, name) {
  await shell.getByRole('button', {name:'Save options',exact:true}).click();
  await shell.getByRole('group',{name:'Save options'}).getByRole('button',{name,exact:true}).click();
}
