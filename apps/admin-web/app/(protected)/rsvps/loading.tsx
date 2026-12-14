import {
  ListSkeleton,
  PageHeaderSkeleton,
} from "../../../components/skeletons";

export default function Loading() {
  return (
    <ListSkeleton
      label="Memuat RSVP…"
      tabs
      header={<PageHeaderSkeleton description actions={1} />}
    />
  );
}
