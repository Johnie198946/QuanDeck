/** Operate the visible search picker, including the focus return used by keyboard users. */
export async function pickWorkLink(root,label,title){
  const button=root.getByRole('button',{name:label,exact:true});
  await button.click();
  const menu=root.getByRole('listbox',{name:label,exact:true});
  await menu.getByRole('option').filter({hasText:title}).click();
  await menu.waitFor({state:'hidden'});
}
