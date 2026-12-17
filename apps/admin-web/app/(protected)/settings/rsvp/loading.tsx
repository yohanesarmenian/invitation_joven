import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat aturan RSVP…"
      header={<PageHeaderSkeleton description />}
    />
  );
}
