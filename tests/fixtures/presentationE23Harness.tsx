import React from 'react';
import { createRoot } from 'react-dom/client';
import { AICoachingPromptCard } from '../../src/components/AICoachingPromptCard';
import StrengthEvidenceHelp from '../../src/components/StrengthEvidenceHelp';
import '../../src/styles.css';

createRoot(document.getElementById('root')!).render(<div style={{ padding: 12 }}>
  <AICoachingPromptCard coachExportText="Literal test evidence 雪" todayIntent={{ dayLabel: 'Friday', assignment: 'Lower B', completed: false }} />
  <StrengthEvidenceHelp />
</div>);
