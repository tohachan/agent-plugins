import { Status } from './ui/index.js';

const records = [{ title: 'North', reviewed: false }, { title: 'South', reviewed: false }];
const rows = document.querySelector('#rows');
for (const record of records) {
  const row = rows.insertRow();
  row.insertCell().textContent = record.title;
  row.insertCell().append(Status({ label: 'Open' }));
}
