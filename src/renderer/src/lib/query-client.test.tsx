import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { useQueryClient } from '@tanstack/react-query'
import { AppQueryClientProvider } from './query-client'

const Probe = () => {
  const client = useQueryClient()
  return <div data-testid="client">{client ? 'yes' : 'no'}</div>
}

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('AppQueryClientProvider', () => {
  it('provides a query client', () => {
    const { getByTestId } = render(
      <AppQueryClientProvider>
        <Probe />
      </AppQueryClientProvider>
    )

    expect(getByTestId('client').textContent).toBe('yes')
  })
})
