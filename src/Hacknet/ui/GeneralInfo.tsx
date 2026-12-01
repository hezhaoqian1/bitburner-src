/**
 * React Component for the Hacknet Node UI
 *
 * Displays general information about Hacknet Nodes
 */
import React from "react";
import Typography from "@mui/material/Typography";

interface IProps {
  hasHacknetServers: boolean;
}

export function GeneralInfo(props: IProps): React.ReactElement {
  return (
    <>
      <Typography>
        The Hacknet is a global, decentralized network of machines. It is used by hackers around the world to perform
        cyberattacks without the fear of being traced.
      </Typography>
      <br />
      {!props.hasHacknetServers ? (
        <>
          <Typography>
            Here you can purchase Hacknet Nodes, specialized machines that can connect and contribute their resources to
            the Hacknet network. They allow you to take a small percentage of profits from hacks performed on the
            network. Essentially, you are renting out your Nodes' computing power.
            <br />
            <br />
            Hacknet Nodes passively earn you money, even when you're offline. You can upgrade Hacknet Nodes to increase
            their earnings.
          </Typography>
          <Typography variant="body2" sx={{ mt: 1, maxWidth: "75ch", color: "warning.main" }}>
            Note: Hacknet Nodes generate passive cash only (they cannot run scripts — buy 'home' RAM or Cloud Servers at
            a Tech Vendor for scripts) and are wiped when you install Augmentations.
          </Typography>
          <Typography variant="body2" color="secondary" sx={{ mt: 0.5, maxWidth: "75ch" }}>
            Tip: Hacknet provides steady early income, but hacking scripts scale much faster. Hover any upgrade button
            below to check its payback time before spending big.
          </Typography>
        </>
      ) : (
        <>
          <Typography>
            Here you can purchase Hacknet Servers, an upgraded version of the Hacknet Node. Hacknet Servers perform
            computations and operations on the network, earning you hashes. Hashes can be spent on a variety of
            upgrades.
            <br />
            <br />
            Hacknet Servers can be used to run scripts, just like regular servers. However, running scripts on a Hacknet
            Server reduces its hash rate by the percentage of its RAM you use.
          </Typography>
          <Typography variant="body2" sx={{ mt: 1, maxWidth: "75ch", color: "warning.main" }}>
            Note: Hacknet Servers, unspent Hashes, and Hash upgrades are reset when you install Augmentations.
          </Typography>
        </>
      )}
    </>
  );
}
