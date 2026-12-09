import {
  InvitationListSkeleton,
  PageHeaderSkeleton,
} from "../../../components/skeletons";

export default function Loading() {
  return <InvitationListSkeleton header={<PageHeaderSkeleton actions={2} />} />;
}
