import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { Toaster } from '@/components/ui/sonner';
import { useAutoClearSimulation } from '@/hooks/useAutoClearSimulation';
import { useJunctionStream } from '@/hooks/useJunctionStream';
import { ControlsPage } from '@/pages/Controls';
import { HealthPage } from '@/pages/Health';
import { HistoryPage } from '@/pages/History';
import { JunctionsPage } from '@/pages/Junctions';
import { MonitorPage } from '@/pages/Monitor';
import { OverviewPage } from '@/pages/Overview';
import { useAppStore } from '@/store/useAppStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 2000,
    },
  },
});

function ConsoleShell() {
  const selectedJunctionId = useAppStore((s) => s.selectedJunctionId);
  useJunctionStream(selectedJunctionId);
  useAutoClearSimulation(selectedJunctionId);

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <AppSidebar />
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/monitor" element={<MonitorPage />} />
        <Route path="/controls" element={<ControlsPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/junctions" element={<JunctionsPage />} />
        <Route path="/health" element={<HealthPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ConsoleShell />
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
