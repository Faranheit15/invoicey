import InvoiceEditor from "@/components/InvoiceEditor";
import { isInvoiceAssistantDemoEnabled } from "@/lib/ai/invoice-assistant/availability";

export default function CreateInvoicePage() {
  return <InvoiceEditor mode="create" aiDemoEnabled={isInvoiceAssistantDemoEnabled()} />;
}
