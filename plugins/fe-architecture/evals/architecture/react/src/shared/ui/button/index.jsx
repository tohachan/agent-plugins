import React from 'react';

export function Button({ type = 'button', ...props }) {
  return <button type={type} {...props} />;
}
