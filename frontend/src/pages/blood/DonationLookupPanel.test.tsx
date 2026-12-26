import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { DonationLookupPanel } from './DonationLookupPanel'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', () => ({ api }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { facility: { id: 4 } } }) }))
const jsQR = vi.hoisted(() => vi.fn())
vi.mock('jsqr', () => ({ default: jsQR }))

const search = (value: string) => {
  fireEvent.change(screen.getByLabelText('Carte ou téléphone'), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }))
}

describe('DonationLookupPanel', () => {
  beforeEach(() => {
    api.get.mockReset()
    api.get.mockResolvedValue({ id: 7, full_name: 'Awa Ndiaye', blood_group: 'O+', is_eligible: true })
  })

  it('cherche par carte quand on scanne le QR code du donneur', async () => {
    renderWithProviders(<DonationLookupPanel />)
    search('JAPPODUNDU:DONNEUR:JD-CDKK-B3TT')
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/api/sang/donors/lookup/', { card_code: 'JAPPODUNDU:DONNEUR:JD-CDKK-B3TT' })
    )
    expect(await screen.findByText('Awa Ndiaye')).toBeInTheDocument()
  })

  it('cherche par téléphone sinon', async () => {
    renderWithProviders(<DonationLookupPanel />)
    search('77 888 99 00')
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/api/sang/donors/lookup/', { phone_number: '77 888 99 00' })
    )
  })

  describe('scan par la caméra', () => {
    const stopTrack = vi.fn()

    /** Caméra, image vidéo et canevas simulés : jsdom n'en fournit aucun. */
    const fakeCamera = () => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }) },
      })
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
      vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
      vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(640)
      vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(480)
      Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', { configurable: true, writable: true, value: null })
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage: vi.fn(),
        getImageData: () => ({ data: new Uint8ClampedArray(4), width: 640, height: 480 }),
      } as unknown as CanvasRenderingContext2D)
    }

    afterEach(() => {
      vi.restoreAllMocks()
      Reflect.deleteProperty(navigator, 'mediaDevices')
      stopTrack.mockReset()
      jsQR.mockReset()
    })

    it('retrouve le donneur dès que la carte est lue, puis éteint la caméra', async () => {
      fakeCamera()
      jsQR.mockReturnValue({ data: 'JAPPODUNDU:DONNEUR:JD-CDKK-B3TT' })
      renderWithProviders(<DonationLookupPanel />)
      fireEvent.click(screen.getByRole('button', { name: 'Scanner' }))

      await waitFor(() =>
        expect(api.get).toHaveBeenCalledWith('/api/sang/donors/lookup/', { card_code: 'JD-CDKK-B3TT' })
      )
      expect(await screen.findByText('Awa Ndiaye')).toBeInTheDocument()
      expect(screen.getByLabelText('Carte ou téléphone')).toHaveValue('JD-CDKK-B3TT')
      expect(screen.queryByLabelText('Image de la caméra')).not.toBeInTheDocument()
      expect(stopTrack).toHaveBeenCalled()
    })

    it('ignore un QR code qui n’est pas une carte donneur', async () => {
      fakeCamera()
      jsQR.mockReturnValue({ data: 'https://exemple.sn/menu' })
      renderWithProviders(<DonationLookupPanel />)
      fireEvent.click(screen.getByRole('button', { name: 'Scanner' }))

      expect(await screen.findByText(/n’est pas une carte Jappo Dundu/)).toBeInTheDocument()
      expect(api.get).not.toHaveBeenCalled()
    })

    it('explique quoi faire quand la caméra est refusée', async () => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: vi.fn().mockRejectedValue(new DOMException('refus', 'NotAllowedError')) },
      })
      renderWithProviders(<DonationLookupPanel />)
      fireEvent.click(screen.getByRole('button', { name: 'Scanner' }))

      expect(await screen.findByText(/Caméra refusée/)).toBeInTheDocument()
    })
  })
})
