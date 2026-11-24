import PageHeader from "../components/ui/PageHeader";
import AIGuardChat from "../components/AIGuardChat";

function Assistant() {
  return (
    <div>
      <PageHeader
        title="AI pollution assistant"
        description="Ask the RAG assistant about air pollution, AQI, pollutants, and health effects. Each question is sent to the existing /api/ask endpoint."
      />
      <AIGuardChat />
    </div>
  );
}

export default Assistant;
