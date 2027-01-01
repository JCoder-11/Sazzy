import React, { useState } from 'react';
import { currentUser, logIn, run } from '../backend';
import { PasswordRules, passwordIsStrong } from './PasswordRules';

// The fields, and the function that sends them. Used inside the Manager and Owner forms.
export function ChangePasswordFields() {
  const [password, setPassword] = useState('');
  return <>
    <label>Current password<input name="old-password" type="password" autoComplete="current-password" required /></label>
    <label>New password<input name="new-password" type="password" autoComplete="new-password" maxLength="128" required
      aria-describedby="change-password-rules" value={password} onChange={event => setPassword(event.target.value)} /></label>
    <PasswordRules id="change-password-rules" value={password} />
    <label>Confirm new password<input name="confirm-password" type="password" autoComplete="new-password" maxLength="128" required /></label>
  </>;
}

export async function changePassword(fields) {
  const next = fields['new-password'];
  if (!passwordIsStrong(next)) throw new Error('Your password must meet every rule in the list.');
  if (next !== fields['confirm-password']) throw new Error('The new passwords do not match.');
  const { email } = currentUser();
  await run('change_my_password', { p_old_password: fields['old-password'], p_new_password: next });
  // The backend ends every old login after a change, so log in again with the new password.
  await logIn(email, next);
}