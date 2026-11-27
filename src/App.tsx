import { Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { Home } from './pages/Home';
import { Strategies } from './pages/Strategies';
import { StrategyDetail } from './pages/StrategyDetail';
import { Deploy } from './pages/Deploy';
import { How } from './pages/How';
import { Leaderboard } from './pages/Leaderboard';
import { Activity } from './pages/Activity';
import { Portfolio } from './pages/Portfolio';
import { Marketplace } from './pages/Marketplace';
import { Swap } from './pages/Swap';
import { Flow } from './pages/Flow';
import { AdvancedTrading } from './pages/AdvancedTrading';
import { CreateToken } from './pages/CreateToken';

export default function App() {
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/deploy" element={<Deploy />} />
        <Route path="/swap" element={<Swap />} />
        <Route path="/flow" element={<Flow />} />
        <Route path="/advanced" element={<AdvancedTrading />} />
        <Route path="/create-token" element={<CreateToken />} />
        <Route path="/portfolio" element={<Portfolio />} />
        <Route path="/strategies" element={<Strategies />} />
        <Route path="/strategies/:address" element={<StrategyDetail />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/marketplace" element={<Marketplace />} />
        <Route path="/analytics" element={<Navigate to="/leaderboard" replace />} />
        <Route path="/activity" element={<Activity />} />
        <Route path="/how" element={<How />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </Shell>
  );
}
