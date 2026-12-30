import React from 'react';
import { Circle, CircleCheck } from 'lucide-react';
import './PasswordRules.css';

// The backend must use these same rules.
export const passwordRules = [
  ['At least 10 characters', value => value.length >= 10],
  ['One capital letter (A-Z)', value => /[A-Z]/.test(value)],
  ['One small letter (a-z)', value => /[a-z]/.test(value)],
  ['One number (0-9)', value => /[0-9]/.test(value)],
  ['One special character (! @ # ?)', value => /[^A-Za-z0-9\s]/.test(value)],
];
export const passwordIsStrong = value => passwordRules.every(([, test]) => test(value));

export function PasswordRules({ id, value }) {
  const met = passwordRules.filter(([, test]) => test(value)).length;
  return <>
    <ul id={id} className="password-rules">{passwordRules.map(([label, test]) => {
      const done = test(value);
      const Icon = done ? CircleCheck : Circle;
      return <li key={label} className={done ? 'done' : ''}><Icon aria-hidden="true" />{label}<span className="rule-state">{done ? ' (done)' : ' (needed)'}</span></li>;
    })}</ul>
    <p className="rule-state" role="status">{value && met + ' of ' + passwordRules.length + ' password rules met'}</p>
  </>;
}