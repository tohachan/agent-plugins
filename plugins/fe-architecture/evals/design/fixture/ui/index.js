/** @param {{label: string, variant?: 'frame'|'plain', size?: 'small'|'regular', onClick?: () => void}} props */
export function Button({ label, variant = 'plain', size = 'regular', onClick }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.dataset.variant = variant;
  button.dataset.size = size;
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

/** @param {{label: string, tone?: 'neutral'|'signal'}} props */
export function Status({ label, tone = 'neutral' }) {
  const element = document.createElement('span');
  element.textContent = label;
  element.dataset.tone = tone;
  return element;
}
