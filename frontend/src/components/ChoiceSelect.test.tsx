import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChoiceSelect } from './ChoiceSelect';

afterEach(cleanup);

const options = [
  { value: 'quick', label: 'Quick', description: 'Check the most common connection issues.' },
  { value: 'full', label: 'Full', description: 'Run every applicable network check.' },
  { value: 'custom', label: 'Custom', description: 'Choose individual checks.' },
];

function Example() {
  const [value, setValue] = useState('quick');
  return <><ChoiceSelect label="Mode" value={value} onChange={setValue} options={options} />
    <button type="button">Outside</button></>;
}

describe('ChoiceSelect', () => {
  it('shows explanations only while choosing and hides them immediately after selection', async () => {
    render(<Example />);
    expect(screen.queryByText(options[0].description)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mode Quick' }));
    expect(screen.getByRole('listbox', { name: 'Mode' })).toHaveFocus();
    expect(screen.getByText(options[0].description)).toBeVisible();
    expect(screen.getByRole('option', { name: 'Full' })).toHaveAccessibleDescription(options[1].description);
    await userEvent.click(screen.getByRole('option', { name: 'Full' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByText(options[1].description)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mode Full' })).toHaveFocus();
  });

  it('supports arrows, Home, End, Enter and Escape without changing a dismissed selection', async () => {
    render(<Example />);
    screen.getByRole('button', { name: 'Mode Quick' }).focus();
    await userEvent.keyboard('{ArrowDown}{End}{ArrowUp}{Enter}');
    expect(screen.getByRole('button', { name: 'Mode Full' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}{Home}{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mode Full' })).toHaveFocus();
  });

  it('closes when focus leaves or the user clicks outside', async () => {
    render(<Example />);
    await userEvent.click(screen.getByRole('button', { name: 'Mode Quick' }));
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mode Quick' }));
    await userEvent.click(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('does not open when disabled', async () => {
    const change = vi.fn();
    render(<ChoiceSelect label="Mode" value="quick" onChange={change} options={options} disabled />);
    await userEvent.click(screen.getByRole('button', { name: 'Mode Quick' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();
  });
});
