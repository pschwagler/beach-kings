import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ShareInviteIcon from '../ShareInviteIcon';

const { getPlayerInviteUrl, shareInvite } = vi.hoisted(() => ({
  getPlayerInviteUrl: vi.fn(), shareInvite: vi.fn(),
}));
vi.mock('../../../services/api', () => ({ getPlayerInviteUrl }));
vi.mock('../../../hooks/useShare', () => ({ default: () => ({ shareInvite }) }));

it('keeps each link with its intended player and can retry a failed lookup', async () => {
  getPlayerInviteUrl.mockResolvedValueOnce({ invite_url: '/invite/first' })
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ invite_url: '/invite/second' });
  const view = render(<ShareInviteIcon playerId={1} playerName="First" />);
  await waitFor(() => expect(screen.getByRole('button')).toBeEnabled());
  view.rerender(<ShareInviteIcon playerId={2} playerName="Second" />);
  expect(screen.getByRole('button')).toBeDisabled();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry invite link for Second' }));
  await waitFor(() => expect(screen.getByRole('button')).toBeEnabled());
  fireEvent.click(screen.getByRole('button'));
  expect(shareInvite).toHaveBeenCalledTimes(1);
  expect(shareInvite).toHaveBeenCalledWith({ name: 'Second', url: '/invite/second' });
});
