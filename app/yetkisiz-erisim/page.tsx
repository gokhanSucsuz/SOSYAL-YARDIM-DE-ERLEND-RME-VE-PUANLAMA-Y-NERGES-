import MobilePanelGatePortal from "@/components/MobilePanelGatePortal";

export default function UnauthorizedDirectAccessPage() {
  const panelUrl =
    process.env.PANEL_URL ||
    process.env.VAKIFPANEL_URL ||
    "https://www.vakifyonetim.space";

  return (
    <MobilePanelGatePortal
      panelUrl={panelUrl}
      appTitle="Sosyal Yardım Değerlendirme ve Puanlama Sistemi"
      postApprovePath="/login"
    />
  );
}
