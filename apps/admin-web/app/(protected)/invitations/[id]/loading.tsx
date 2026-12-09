import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat detail undangan…"
      header={<PageHeaderSkeleton actions={2} description />}
      cards={[40, 56]}
    />
  );
}
