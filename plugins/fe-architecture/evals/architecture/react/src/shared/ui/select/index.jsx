import React from 'react';

export function Select({ label, value, onChange, options }) {
  return <label>{label}<select value={value} onChange={e => onChange(e.target.value)}>
    {options.map(option => <option key={option}>{option}</option>)}
  </select></label>;
}
