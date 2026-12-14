import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';

describe('LightCare Frontend Landing & Navigation', () => {
  it('renders the editorial LightCare landing page, interactive consultation preview, and 2G Lite toggle', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/public/stats')) {
        return new Response(
          JSON.stringify({
            verifiedDoctors: 0,
            publicSpecialistsCount: 20,
            completedConsultations: 0,
            specializationsCount: 10,
            verifiedHospitals: 0,
            officialHospitalsCount: 10,
            averageRating: null,
          }),
          { status: 200 }
        );
      }
      if (url.includes('/public/specializations')) {
        return new Response(
          JSON.stringify({
            specializations: [
              { id: '1', name: 'General Medicine', slug: 'general-medicine', description: 'Primary care', icon: 'Stethoscope', verified_doctor_count: 0, directory_specialist_count: 6 },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/public/specialists')) {
        return new Response(
          JSON.stringify({
            specialists: [
              {
                id: 'ps-1',
                full_name: 'Dr. Arun S.',
                qualifications: 'MBBS, MD (Internal Medicine), FAIMER Fellow',
                designation: 'Consultant, Internal Medicine',
                specialization_slug: 'general-medicine',
                department_name: 'Internal Medicine',
                experience_summary: null,
                hospital_name: 'KMC Hospital, Dr. B.R. Ambedkar Circle',
                hospital_address: 'Dr. B.R. Ambedkar Circle, Mangalore - 575001, Karnataka',
                hospital_phone: '0824 286 5000',
                hospital_website: 'https://www.manipalhospitals.com/mangalore/',
                source_name: 'Manipal Hospitals Mangalore Official Directory',
                source_url: 'https://www.manipalhospitals.com/mangalore/doctors',
              },
            ],
            pagination: { page: 1, totalPages: 1, total: 1 },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/doctors')) {
        return new Response(JSON.stringify({ doctors: [], pagination: { page: 1, totalPages: 1, total: 0 } }), { status: 200 });
      }
      if (url.includes('/hospitals/nearby')) {
        return new Response(
          JSON.stringify({ configured: false, fallbackNotice: 'Test fallback', hospitals: [], emergencyDisclaimer: 'Dial 108' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ testimonials: [] }), { status: 200 });
    });

    render(<App />);

    expect(screen.getByLabelText(/Care that reaches, every village, on any network/i)).toBeInTheDocument();
    expect(screen.getByText('TELEMEDICINE FOR RURAL INDIA & MANGALURU')).toBeInTheDocument();
    expect(screen.getByText('Chat in kilobytes.')).toBeInTheDocument();
    expect(screen.getAllByText('112').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('108').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('102').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Everything you need for better healthcare/i)).toBeInTheDocument();
    expect(screen.getByText(/Healthcare that works even with weak internet/i)).toBeInTheDocument();
    expect(await screen.findByText('Dr. Arun S.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fever & Cold' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Common Diseases' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Book Now' })).toHaveAttribute('href', '/book/specialist/ps-1');
    expect(screen.getAllByText('Credit: Developed and Deployed by Tharun SR').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Tharun SR').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Noorsbha Patil').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Kavya').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Meghana').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Tejas').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Khalandhar').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Thanusha').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('1st Year Aero').length).toBeGreaterThanOrEqual(1);

    // Interactive Bandwidth Mode Comparison Switcher
    expect(screen.getByText('Bandwidth Mode Comparison')).toBeInTheDocument();
    expect(screen.getByText(/24 kbps \(98% Saved\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Text Fallback' }));
    expect(screen.getByText(/0\.5 kbps \(~150B JSON\)/i)).toBeInTheDocument();

    // 2G Lite Mode Toggle
    const liteBtn = screen.getByRole('button', { name: '2G Lite Mode' });
    expect(liteBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(liteBtn);
    expect(document.documentElement.classList.contains('lite-mode')).toBe(true);
    expect(screen.getByRole('button', { name: '2G/3G Lite: ON' })).toHaveAttribute('aria-pressed', 'true');
  });
});
