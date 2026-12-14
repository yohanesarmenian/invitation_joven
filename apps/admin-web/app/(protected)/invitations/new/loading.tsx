import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat acara pernikahan…"
      header={<PageHeaderSkeleton description />}
      cards={[96]}
    />
  );
}
