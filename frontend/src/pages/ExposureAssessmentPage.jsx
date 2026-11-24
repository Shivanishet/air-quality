import PageHeader from "../components/ui/PageHeader";
import ExposureAssessment from "../components/ExposureAssessment";

function ExposureAssessmentPage() {
  return (
    <div>
      <PageHeader
        title="Pollution exposure assessment"
        description="Estimate PM2.5 and PM10 concentration-time indicators from the latest measured values and your activity duration."
      />
      <ExposureAssessment />
    </div>
  );
}

export default ExposureAssessmentPage;
