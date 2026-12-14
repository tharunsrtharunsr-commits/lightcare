import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Footer } from './components/Footer';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Navbar } from './components/Navbar';
import { ProtectedRoute, SkeletonCard } from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { NetworkProvider } from './context/NetworkContext';
import { LandingPage } from './pages/LandingPage';

// Lazy-loaded portals and feature routes for minimal initial 2G/3G JS bundle
const LoginPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.LoginPage })));
const PatientRegisterPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.PatientRegisterPage }))
);
const DoctorRegisterPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.DoctorRegisterPage }))
);
const HospitalRegisterPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.HospitalRegisterPage }))
);
const DoctorsPage = lazy(() => import('./pages/DoctorsPage').then((m) => ({ default: m.DoctorsPage })));
const DoctorProfilePage = lazy(() =>
  import('./pages/DoctorProfilePage').then((m) => ({ default: m.DoctorProfilePage }))
);
const HospitalsPage = lazy(() => import('./pages/HospitalsPage').then((m) => ({ default: m.HospitalsPage })));
const BookingPage = lazy(() =>
  import('./pages/BookingCheckoutPage').then((m) => ({ default: m.BookingPage }))
);
const PaymentCheckoutPage = lazy(() =>
  import('./pages/BookingCheckoutPage').then((m) => ({ default: m.PaymentCheckoutPage }))
);
const PatientDashboard = lazy(() =>
  import('./pages/PatientDashboard').then((m) => ({ default: m.PatientDashboard }))
);
const DoctorDashboard = lazy(() =>
  import('./pages/DoctorDashboard').then((m) => ({ default: m.DoctorDashboard }))
);
const AdminDashboard = lazy(() =>
  import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const HospitalPortalPage = lazy(() =>
  import('./pages/HospitalPortalPage').then((m) => ({ default: m.HospitalPortalPage }))
);
const ConsultationRoomPage = lazy(() =>
  import('./pages/ConsultationRoomPage').then((m) => ({ default: m.ConsultationRoomPage }))
);
const PrescriptionsPage = lazy(() =>
  import('./pages/PrescriptionsPage').then((m) => ({ default: m.PrescriptionsPage }))
);
const MedicalRecordsPage = lazy(() =>
  import('./pages/MedicalRecordsPage').then((m) => ({ default: m.MedicalRecordsPage }))
);
const NotificationsPage = lazy(() =>
  import('./pages/UserPages').then((m) => ({ default: m.NotificationsPage }))
);
const ProfilePage = lazy(() => import('./pages/UserPages').then((m) => ({ default: m.ProfilePage })));
const SupportPage = lazy(() => import('./pages/UserPages').then((m) => ({ default: m.SupportPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const RouteFallback = () => (
  <div className="mx-auto max-w-4xl p-6">
    <SkeletonCard lines={4} />
  </div>
);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <NetworkProvider>
        <AuthProvider>
          <BrowserRouter>
            <div className="flex min-h-screen flex-col bg-white">
              <Navbar />
              <main className="flex-1">
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="/" element={<LandingPage />} />
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/doctor/login" element={<LoginPage defaultRoleLabel="Doctor" />} />
                    <Route path="/register/patient" element={<PatientRegisterPage />} />
                    <Route path="/register/doctor" element={<DoctorRegisterPage />} />
                    <Route path="/register/hospital" element={<HospitalRegisterPage />} />

                    <Route path="/doctors" element={<DoctorsPage />} />
                    <Route path="/doctors/:id" element={<DoctorProfilePage />} />
                    <Route path="/hospitals" element={<HospitalsPage />} />
                    <Route path="/support" element={<SupportPage />} />

                    <Route path="/book/:doctorId" element={<BookingPage />} />
                    <Route path="/book/specialist/:specialistId" element={<BookingPage />} />
                    <Route
                      path="/checkout/:appointmentId"
                      element={
                        <ProtectedRoute roles={['patient']}>
                          <PaymentCheckoutPage />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/patient/dashboard"
                      element={
                        <ProtectedRoute roles={['patient']}>
                          <PatientDashboard />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/doctor/dashboard"
                      element={
                        <ProtectedRoute roles={['doctor']}>
                          <DoctorDashboard />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/doctor/verification"
                      element={
                        <ProtectedRoute roles={['doctor']}>
                          <DoctorDashboard focusVerification />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/admin/dashboard"
                      element={
                        <ProtectedRoute roles={['admin']}>
                          <AdminDashboard />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/hospital/portal"
                      element={
                        <ProtectedRoute roles={['hospital_admin']}>
                          <HospitalPortalPage />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/consultation/:id"
                      element={
                        <ProtectedRoute roles={['patient', 'doctor']}>
                          <ConsultationRoomPage />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/prescriptions"
                      element={
                        <ProtectedRoute roles={['patient', 'doctor']}>
                          <PrescriptionsPage />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/records"
                      element={
                        <ProtectedRoute roles={['patient', 'doctor']}>
                          <MedicalRecordsPage />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/notifications"
                      element={
                        <ProtectedRoute>
                          <NotificationsPage />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/profile"
                      element={
                        <ProtectedRoute>
                          <ProfilePage />
                        </ProtectedRoute>
                      }
                    />
                    <Route path="*" element={<LandingPage />} />
                  </Routes>
                </Suspense>
              </main>
              <Footer />
              <MobileBottomNav />
            </div>
          </BrowserRouter>
        </AuthProvider>
      </NetworkProvider>
    </QueryClientProvider>
  );
}

export default App;
