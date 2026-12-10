import {
  ListSkeleton,
  PageHeaderSkeleton,
} from "../../../components/skeletons";

export default function Loading() {
  return (
    <ListSkeleton
      label="Memuat acara…"
      filters={false}
      header={<PageHeaderSkeleton description actions={2} />}
    />
  );
}
